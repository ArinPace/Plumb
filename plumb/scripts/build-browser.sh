#!/usr/bin/env bash
set -eu
# Use a self-contained Linux Python build. Keep the local environment out of the function.
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
if [ -z "${PLUMB_PYTHON_ROOT:-}" ]; then
 python3 -m pip install --target "$stage/bootstrap" uv
 "$stage/bootstrap/bin/uv" python install 3.12 --install-dir "$stage/python"
 PLUMB_PYTHON_ROOT=$(dirname "$(dirname "$(find "$stage/python" -name python3.12 -type f | head -1)")")
fi
lib=lib/python3.12
out="$stage/files"
mkdir -p "$out/bin" "$out/$lib"
cp -L "$PLUMB_PYTHON_ROOT/bin/python3.12" "$out/bin/python3.12"
if ldd "$out/bin/python3.12" |grep -q 'libpython'; then cp -L "$PLUMB_PYTHON_ROOT/lib/libpython3.12.so.1.0" "$out/lib/";fi
(cd "$PLUMB_PYTHON_ROOT/$lib"; tar --exclude=site-packages --exclude=__pycache__ --exclude=test --exclude=idlelib --exclude=tkinter --exclude=ensurepip -cf - .) | tar xf - -C "$out/$lib"
if [ -n "${PLUMB_PACKAGES:-}" ]; then
 mkdir -p "$out/$lib/site-packages"
 for mod in typing_extensions.py browser_use browser_harness cdp_use websockets idna dotenv certifi;do cp -r "$PLUMB_PACKAGES/$mod" "$out/$lib/site-packages/";done
else
 "$stage/bootstrap/bin/uv" pip install --no-deps --target "$out/$lib/site-packages" typing-extensions browser-use==1.0.12 browser-harness==0.1.16 cdp-use==1.4.5 websockets==15.0.1 idna==3.20 python-dotenv==1.2.4 certifi
fi
# Use the harness authenticated loopback transport for hosts without Unix sockets.
sed -i 's/^    if not IS_WINDOWS:/    if False:/;s/if IS_WINDOWS: return/if True: return/;s/if not IS_WINDOWS else port_path(name)/if False else port_path(name)/' "$out/$lib/site-packages/browser_harness/_ipc.py"
PYTHONHOME="$out" LD_LIBRARY_PATH="$out/lib" "$out/bin/python3.12" -B -c 'from browser_use import Browser; import browser_harness.daemon'
tar -czf server/browser-runtime.tar.gz --exclude=__pycache__ -C "$out" .
