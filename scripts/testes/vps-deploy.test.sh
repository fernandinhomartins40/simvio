#!/usr/bin/env bash
# Testa a volta para a release anterior do scripts/vps-deploy.sh, sem VPS:
# docker, curl, ss e sleep são trocados por simulações no PATH.
set -uo pipefail

RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
falhas=0
total=0

confere() {
  total=$((total + 1))
  if eval "$2"; then printf 'ok    %s\n' "$1"; else falhas=$((falhas + 1)); printf 'FALHA %s\n' "$1"; fi
}

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
mkdir -p "$TMP/bin"

# docker: registra as chamadas; "compose up" grava a release no ar e falha quando ela está em falha_up
# (é o que o compose faz quando a migração falha ou a api nova fica unhealthy).
cat > "$TMP/bin/docker" <<'STUB'
#!/usr/bin/env bash
printf '%s\n' "$*" >> "$ESTADO/docker.log"
case "$1 $2" in
  "compose up")
    printf '%s\n' "$RELEASE" > "$ESTADO/no_ar"
    printf '%s\n' "$RELEASE" >> "$ESTADO/ups"
    if grep -qxF "$RELEASE" "$ESTADO/falha_up" 2>/dev/null; then
      echo "dependency failed to start: container simvio-api-1 is unhealthy" >&2
      exit 1
    fi ;;
  "login "*) cat >/dev/null ;;
esac
exit 0
STUB
# curl: /api/readyz responde só quando a release no ar está entre as saudáveis.
cat > "$TMP/bin/curl" <<'STUB'
#!/usr/bin/env bash
[ -f "$ESTADO/no_ar" ] && grep -qxF "$(cat "$ESTADO/no_ar")" "$ESTADO/saudaveis" 2>/dev/null
STUB
printf '#!/usr/bin/env bash\nexit 0\n' > "$TMP/bin/sleep"
printf '#!/usr/bin/env bash\nexit 0\n' > "$TMP/bin/ss"
chmod +x "$TMP/bin/"*

# cenario <nome> <release anterior ou vazio> <releases saudáveis> <releases em que o up falha>
cenario() {
  DIR="$TMP/$1"
  mkdir -p "$DIR/estado"
  cp "$RAIZ/scripts/vps-deploy.sh" "$DIR/"
  printf 'SIMVIO_PORT=18080\n' > "$DIR/.env"
  [ -n "$2" ] && printf '%s\n' "$2" > "$DIR/.release"
  [ -n "$2" ] && printf '%s\n' "$2" > "$DIR/estado/no_ar"
  printf '%s\n' "$3" > "$DIR/estado/saudaveis"
  printf '%s\n' "$4" > "$DIR/estado/falha_up"
  : > "$DIR/estado/ups"
  printf 'token-ficticio' | PATH="$TMP/bin:$PATH" ESTADO="$DIR/estado" \
    RELEASE=nova IMAGE_PREFIX=ghcr.io/exemplo/simvio- GHCR_USER=exemplo \
    timeout 30 bash "$DIR/vps-deploy.sh" >"$DIR/saida.log" 2>&1
  ST=$?
}

ups() { tr '\n' ' ' < "$DIR/estado/ups" | sed 's/ $//'; }

# 1. Nova saudável.
cenario nova_ok anterior "nova" ""
confere "nova saudável: termina com sucesso" "[ $ST -eq 0 ]"
confere "nova saudável: grava a nova em .release" "[ \"\$(cat '$DIR/.release')\" = nova ]"
confere "nova saudável: um único up" "[ \"\$(ups)\" = nova ]"

# 2. O up passa, mas /api/readyz não responde: volta para a anterior.
cenario readyz_falha anterior "anterior" ""
confere "readyz falha: termina com erro" "[ $ST -eq 1 ]"
confere "readyz falha: sobe a anterior depois da nova" "[ \"\$(ups)\" = 'nova anterior' ]"
confere "readyz falha: avisa que a anterior voltou" "grep -q 'anterior voltou ao ar' '$DIR/saida.log'"
confere "readyz falha: .release continua na anterior" "[ \"\$(cat '$DIR/.release')\" = anterior ]"

# 3. O próprio up falha (migração quebrada ou api unhealthy): também volta.
cenario up_falha anterior "anterior" "nova"
confere "up falha: termina com erro" "[ $ST -eq 1 ]"
confere "up falha: sobe a anterior" "[ \"\$(ups)\" = 'nova anterior' ]"
confere "up falha: avisa que a anterior voltou" "grep -q 'anterior voltou ao ar' '$DIR/saida.log'"
confere "up falha: .release continua na anterior" "[ \"\$(cat '$DIR/.release')\" = anterior ]"

# 4. Nova e anterior quebradas: tenta, e não diz que voltou.
cenario as_duas anterior "" ""
confere "as duas quebradas: termina com erro" "[ $ST -eq 1 ]"
confere "as duas quebradas: tentou a anterior" "[ \"\$(ups)\" = 'nova anterior' ]"
confere "as duas quebradas: avisa que a anterior também falhou" \
  "grep -q 'também não ficou saudável' '$DIR/saida.log' && ! grep -q 'voltou ao ar' '$DIR/saida.log'"

# 5. Primeiro deploy, sem release anterior: não tem para onde voltar.
cenario primeiro "" "" "nova"
confere "primeiro deploy quebrado: termina com erro" "[ $ST -eq 1 ]"
confere "primeiro deploy quebrado: nenhum segundo up" "[ \"\$(ups)\" = nova ]"
confere "primeiro deploy quebrado: não cria .release" "[ ! -f '$DIR/.release' ]"

printf '\n%d de %d verificações ok\n' "$((total - falhas))" "$total"
[ "$falhas" -eq 0 ]
