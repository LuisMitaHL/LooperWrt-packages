#!/bin/sh
# Lightweight static validation for luci-app-usteer-pro.
# No daemon or OpenWrt build tree is required.

set -eu

ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)

fail() {
	echo "FAIL: $*" >&2
	exit 1
}

for f in \
	Makefile SPEC.md \
	root/usr/share/luci/menu.d/luci-app-usteer-pro.json \
	root/usr/share/rpcd/acl.d/luci-app-usteer-pro.json \
	htdocs/luci-static/resources/view/usteer/usteer.js \
	htdocs/luci-static/resources/view/usteer/helpers.js \
	po/templates/usteer.pot \
	po/es/usteer.po; do
	[ -f "$ROOT/$f" ] || fail "missing $f"
done

# Syntax-check the LuCI JS files when node is available.
if command -v node >/dev/null 2>&1; then
	for js in usteer.js helpers.js; do
		node --check "$ROOT/htdocs/luci-static/resources/view/usteer/$js" ||
			fail "node --check failed for $js"
	done
	echo "ok: node --check"
else
	echo "skip: node not installed (JS syntax check)"
fi

# Validate the PO catalog with gettext tools when available.
if command -v msgfmt >/dev/null 2>&1; then
	msgfmt --check --output-file=/dev/null "$ROOT/po/es/usteer.po" ||
		fail "msgfmt validation failed for po/es/usteer.po"
	echo "ok: msgfmt"
fi
if command -v msgcmp >/dev/null 2>&1; then
	msgcmp --use-untranslated "$ROOT/po/es/usteer.po" "$ROOT/po/templates/usteer.pot" ||
		fail "po/es/usteer.po does not match po/templates/usteer.pot"
	echo "ok: msgcmp"
fi

python3 - "$ROOT" <<'PY'
import json
import os
import re
import subprocess
import sys
import tempfile

root = sys.argv[1]
js_dir = os.path.join(root, 'htdocs/luci-static/resources/view/usteer')
js_files = [os.path.join(js_dir, 'usteer.js'), os.path.join(js_dir, 'helpers.js')]
js = '\n'.join(open(p, encoding='utf-8').read() for p in js_files)

# 1. No legacy daemon methods, stock usteer object, probing tools or external assets.
forbidden = [
    r'\b(get_node|class_by_bssid|set_config|update_config|set_node_data|delete_node_data)\b',
    r'hostapd_cli', r'iwinfo', r'logread', r'fs\.exec',
    r'https?://', r'<script\b', r'<link\b',
    r"require\s*\(\s*['\"]usteer['\"]\s*\)", r"require\s+['\"]usteer['\"]",
    r"object\s*:\s*['\"]usteer['\"]",
]
for pat in forbidden:
    m = re.search(pat, js)
    if m:
        raise SystemExit('forbidden JS reference matched %r: %r' % (pat, m.group(0)))
print('ok: no legacy method/object/probing references')

# 2. Standard LuCI module style and deep-linkable view entry point.
for marker in ["'require view'", "'require uci'", "'require rpc'", 'view.extend(']:
    if marker not in js:
        raise SystemExit('missing LuCI idiom: %s' % marker)
helpers = open(os.path.join(js_dir, 'helpers.js'), encoding='utf-8').read()
for marker in ["'require baseclass'", 'return baseclass.extend(']:
    if marker not in helpers:
        raise SystemExit('helpers.js must export a LuCI class: missing %s' % marker)
if not re.search(r'["\']path["\']\s*:\s*["\']usteer/usteer["\']', open(os.path.join(root, 'root/usr/share/luci/menu.d/luci-app-usteer-pro.json')).read()):
    raise SystemExit('menu path does not point at view usteer/usteer')
print('ok: LuCI view idiom and menu path')

# 3. Collect RPC declarations and ensure exactly the least-privilege daemon methods are declared.
declared = set()
declared_objects = set()
for m in re.finditer(r'rpc\.declare\(\{', js):
    end = js.find('});', m.end())
    if end < 0:
        raise SystemExit('unterminated rpc.declare block')
    block = js[m.end():end]
    om = re.search(r"object\s*:\s*['\"]([^'\"]+)['\"]", block)
    mm = re.search(r"method\s*:\s*['\"]([^'\"]+)['\"]", block)
    if not om or not mm:
        raise SystemExit('rpc.declare missing object/method: %r' % block[:120])
    declared_objects.add(om.group(1))
    declared.add(mm.group(1))
if declared_objects != {'usteer-pro'}:
    raise SystemExit('unexpected rpc.declare object(s): %r' % declared_objects)

expected_rpc = {
    'get_schema', 'get_config', 'get_status', 'get_events',
    'local_info', 'remote_info', 'remote_hosts',
    'get_clients', 'get_client_info', 'connected_clients',
}
if declared != expected_rpc:
    raise SystemExit('rpc.declare methods differ from expected API: %r' % (declared ^ expected_rpc))
print('ok: ubus methods match expected usteer-pro contract')

# 4. UCI access must be scoped to config 'usteer-pro' only.
for m in re.finditer(r'uci\.(?:load|unload)\(\s*[\'"]([^\'"]+)[\'"]', js):
    if m.group(1) != 'usteer-pro':
        raise SystemExit('unexpected uci config in load/unload: %s' % m.group(1))
if 'CONFIG' not in js or "'usteer-pro'" not in open(js_files[1], encoding='utf-8').read():
    raise SystemExit('missing shared uci config constant')

# 5. ACL JSON is least privilege and grants read/write config only.
acl = json.load(open(os.path.join(root, 'root/usr/share/rpcd/acl.d/luci-app-usteer-pro.json')))
if set(acl) != {'luci-app-usteer-pro'}:
    raise SystemExit('ACL must contain only luci-app-usteer-pro')
entry = acl['luci-app-usteer-pro']
if set(entry) - {'description', 'read', 'write'}:
    raise SystemExit('unexpected ACL keys: %r' % set(entry))
read = entry['read']
write = entry['write']
if set(read) != {'ubus', 'uci'} or set(write) != {'ubus', 'uci'}:
    raise SystemExit('ACL read/write may only grant ubus and uci')
if read['uci'] != ['usteer-pro'] or write['uci'] != ['usteer-pro']:
    raise SystemExit('ACL uci config scope must be only usteer-pro')
if set(read['ubus']) != {'uci', 'usteer-pro'}:
    raise SystemExit('ACL read ubus objects unexpected: %r' % read['ubus'])
if read['ubus']['uci'] != ['get']:
    raise SystemExit('ACL read uci ubus grant unexpected')
if set(read['ubus']['usteer-pro']) != expected_rpc:
    raise SystemExit('ACL read usteer-pro methods unexpected')
if set(write['ubus']) != {'uci'}:
    raise SystemExit('ACL write ubus must only grant uci methods')
if set(write['ubus']['uci']) != {'set', 'add', 'delete', 'order', 'apply', 'confirm'}:
    raise SystemExit('ACL write uci ubus grant unexpected')
if 'file' in read or 'file' in write:
    raise SystemExit('ACL grants unexpected file scope')
if 'usteer-pro' in write.get('ubus', {}):
    raise SystemExit('daemon ubus methods must remain read-only')
print('ok: ACL least privilege')

# 6. Menu entry.
menu = json.load(open(os.path.join(root, 'root/usr/share/luci/menu.d/luci-app-usteer-pro.json')))
if list(menu) != ['admin/network/usteer']:
    raise SystemExit('unexpected menu key(s)')
m = menu['admin/network/usteer']
if m.get('title') != 'Usteer Pro' or m.get('action', {}).get('type') != 'view':
    raise SystemExit('menu title/action incorrect')
if m.get('action', {}).get('path') != 'usteer/usteer':
    raise SystemExit('menu path incorrect')
if m.get('depends', {}).get('acl') != ['luci-app-usteer-pro']:
    raise SystemExit('menu ACL dependency incorrect')
print('ok: menu entry')

# 7. Makefile installs all JS files, menu/ACL and the compiled Spanish catalog.
makefile = open(os.path.join(root, 'Makefile'), encoding='utf-8').read()
for needle in ('luci-base/host', 'po2lmo', 'po/es/usteer.po',
               'usteer.es.lmo', 'menu.d/luci-app-usteer-pro.json',
               'acl.d/luci-app-usteer-pro.json',
               'htdocs/luci-static/resources/view/usteer/usteer.js',
               'htdocs/luci-static/resources/view/usteer/helpers.js'):
    if needle not in makefile:
        raise SystemExit('Makefile missing %s' % needle)
print('ok: Makefile install inputs')

# 8. PO parity: POT/ES same msgids, no untranslated/fuzzy entries, format placeholders match.
def parse_po(path):
    text = open(path, encoding='utf-8').read()
    entries = {}
    cur_id = None
    cur_str = None
    flags = []
    def unquote(s):
        return re.sub(r'\\(.)', lambda m: {'n': '\n', 't': '\t', '"': '"', '\\': '\\'}.get(m.group(1), m.group(1)), s)
    block = []
    for line in text.splitlines() + ['']:
        if not line.strip():
            if not block:
                continue
            flags = []
            cur_id = None
            cur_str = None
            for b in block:
                if b.startswith('#,'):
                    flags.extend(x.strip() for x in b[2:].split(','))
                elif b.startswith('msgid '):
                    cur_id = unquote(b[6:].strip()[1:-1])
                elif b.startswith('msgstr '):
                    cur_str = unquote(b[7:].strip()[1:-1])
            if cur_id:
                if cur_id in entries:
                    raise SystemExit('duplicate msgid in %s: %r' % (path, cur_id))
                entries[cur_id] = (cur_str, flags)
            block = []
        else:
            block.append(line.strip())
    return entries

pot = parse_po(os.path.join(root, 'po/templates/usteer.pot'))
es = parse_po(os.path.join(root, 'po/es/usteer.po'))
if set(pot) != set(es):
    raise SystemExit('PO/POT msgid mismatch: missing=%r extra=%r' % (set(pot) - set(es), set(es) - set(pot)))
for msgid, (msgstr, flags) in es.items():
    if not msgstr:
        raise SystemExit('untranslated msgid: %r' % msgid)
    if 'fuzzy' in flags:
        raise SystemExit('fuzzy msgid: %r' % msgid)
    if re.findall(r'%[sd%]', msgid) != re.findall(r'%[sd%]', msgstr):
        raise SystemExit('placeholder mismatch for msgid: %r' % msgid)
print('ok: Spanish PO complete (%d msgids)' % len(es))

# 9. If xgettext is available, ensure JS source strings still match the template.
if subprocess.call(['sh', '-c', 'command -v xgettext >/dev/null 2>&1']) == 0:
    with tempfile.TemporaryDirectory() as td:
        out = os.path.join(td, 'new.pot')
        subprocess.check_call(['xgettext', '--language=JavaScript', '--keyword=_',
                               '--from-code=UTF-8', '--no-wrap', '-o', out] + js_files)
        fresh = parse_po(out)
        if set(fresh) != set(pot):
            raise SystemExit('JS strings differ from po/templates/usteer.pot: missing_in_pot=%r extra_in_pot=%r' %
                             (set(fresh) - set(pot), set(pot) - set(fresh)))
    print('ok: POT matches JS source strings')
else:
    print('skip: xgettext not installed (POT freshness check)')
PY

echo "All luci-app-usteer-pro checks passed."
