#!/usr/bin/env python3
"""Make the generated Capacitor project feel like an app instead of a web page.

`npx cap add android` rebuilds android/ from the template on every CI run, so the
launcher label, the window background and the status bar colours are applied here
after generation, and then verified. This script never touches the web assets.
"""
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
AND = ROOT / 'android'
RES = AND / 'app/src/main/res'
LABEL = 'NowOn'
BG = '#0b0e13'


def fail(msg):
    print('FAIL: ' + msg)
    sys.exit(1)


colors = RES / 'values/colors.xml'
if not colors.exists():
    colors.write_text('<?xml version="1.0" encoding="utf-8"?>\n<resources>\n</resources>\n', encoding='utf-8')
ctext = colors.read_text(encoding='utf-8')
if 'app_background' not in ctext:
    ctext = ctext.replace('</resources>', '    <color name="app_background">%s</color>\n</resources>' % BG)
    colors.write_text(ctext, encoding='utf-8')

styles = RES / 'values/styles.xml'
if not styles.exists():
    fail('styles.xml missing at %s' % styles)
s = styles.read_text(encoding='utf-8')


def add_items(style_name, items):
    global s
    m = re.search(r'<style name="%s"[^>]*>(.*?)</style>' % re.escape(style_name), s, re.S)
    if not m:
        print('note: style %s not present in styles.xml' % style_name)
        return
    body = m.group(1)
    extra = ''.join(
        '    <item name="%s">%s</item>\n' % (k, v) for k, v in items if 'name="%s"' % k not in body
    )
    if not extra:
        return
    s = s[: m.start(1)] + body.rstrip('\n') + '\n' + extra + s[m.end(1):]


add_items('AppTheme.NoActionBar', [
    ('android:windowBackground', '@color/app_background'),
    ('android:statusBarColor', '@color/app_background'),
    ('android:navigationBarColor', '@color/app_background'),
    ('android:windowLightStatusBar', 'false'),
    ('android:windowLightNavigationBar', 'false'),
])
add_items('AppTheme.NoActionBarLaunch', [
    ('android:windowBackground', '@color/app_background'),
    ('android:statusBarColor', '@color/app_background'),
    ('android:navigationBarColor', '@color/app_background'),
    ('windowSplashScreenBackground', '@color/app_background'),
    ('android:windowLightStatusBar', 'false'),
])
styles.write_text(s, encoding='utf-8')

strings = RES / 'values/strings.xml'
if strings.exists():
    st = strings.read_text(encoding='utf-8')
    st = re.sub(r'<string name="app_name">[^<]*</string>',
                '<string name="app_name">%s</string>' % LABEL, st)
    st = re.sub(r'<string name="title_activity_main">[^<]*</string>',
                '<string name="title_activity_main">%s</string>' % LABEL, st)
    strings.write_text(st, encoding='utf-8')

man = AND / 'app/src/main/AndroidManifest.xml'
mtext = man.read_text(encoding='utf-8')
if re.search(r'android:label="[^"]*"', mtext):
    mtext = re.sub(r'android:label="[^"]*"', 'android:label="%s"' % LABEL, mtext, count=1)
else:
    mtext = mtext.replace('<application ', '<application android:label="%s" ' % LABEL, 1)
man.write_text(mtext, encoding='utf-8')

# --- verify what the build will actually ship -------------------------------
if 'android:label="%s"' % LABEL not in mtext:
    fail('launcher label is not %s' % LABEL)
cfg = (AND / 'app/src/main/assets/capacitor.config.json')
if cfg.exists() and '"server"' in cfg.read_text(encoding='utf-8'):
    fail('capacitor.config.json carries a server.url, the app would load a remote page')
if not (AND / 'app/src/main/assets/public/index.html').exists():
    fail('bundled web assets are missing from assets/public')

print('launcher label:', re.search(r'android:label="([^"]+)"', mtext).group(1))
print('app_name string:', re.search(r'<string name="app_name">([^<]*)</string>',
                                    strings.read_text(encoding='utf-8')).group(1) if strings.exists() else 'n/a')
theme = re.search(r'<style name="AppTheme.NoActionBar".*?</style>', s, re.S)
print('theme:')
print(theme.group(0) if theme else 'n/a')
