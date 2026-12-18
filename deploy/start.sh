#!/bin/sh
set -eu
# Empty host volumes can be owned by root even when the image directory isn't.
if [ "$(id -u)" = 0 ]; then
  chown 10001:10001 /data/files
  chmod 700 /data/files
  exec setpriv --reuid=10001 --regid=10001 --clear-groups --no-new-privs /usr/local/bin/prodo-server
fi
exec /usr/local/bin/prodo-server
