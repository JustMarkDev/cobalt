#!/bin/sh
set -eu

version=8.24.0
source_sum=fc2186817a3966cc99567da5d7284bcd5ed0538d654a634f666ebeeeebe4b174
roots=cacert-2026-12-03.pem
roots_sum=e356a5219f234da64b8589947e3a6f1ed9fc0906358c8d354d804bf3c0ff2f12

apk add --no-cache build-base curl linux-headers openssl-dev openssl-libs-static perl pkgconf xz >/dev/null
mkdir /build
cd /build
curl -fsSL "https://curl.se/download/curl-$version.tar.xz" -o curl.tar.xz
curl -fsSL "https://curl.se/ca/$roots" -o roots.pem
printf '%s  curl.tar.xz\n%s  roots.pem\n' "$source_sum" "$roots_sum" | sha256sum -c -
tar -xJf curl.tar.xz --strip-components=1

./configure --quiet \
  --disable-shared --enable-static \
  --with-openssl --without-ca-bundle --without-ca-path --with-ca-embed=/build/roots.pem \
  --without-brotli --without-libidn2 --without-libpsl --without-nghttp2 --without-zlib --without-zstd \
  --disable-dict --disable-file --disable-ftp --disable-gopher --disable-imap --disable-ipfs \
  --disable-ldap --disable-ldaps --disable-mqtt --disable-pop3 --disable-rtsp --disable-smb \
  --disable-smtp --disable-telnet --disable-tftp --disable-websockets \
  --disable-docs --disable-manual
make -s -j"$(nproc)" LDFLAGS=-all-static
strip src/curl
cp src/curl /out/curl
cp COPYING /out/curl.txt
chown "$OWNER" /out/curl /out/curl.txt
