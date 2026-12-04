#!/usr/bin/env python3
"""Rewrite every place the website shows store hours from hours.json.
Usage: python3 tools/sync_hours.py        (writes files)
       python3 tools/sync_hours.py --check (only reports; exit 1 if files are out of date)
Yearly closures (Jan 1, Memorial Day, Jul 4, Labor Day, Dec 25) are rules inside status.js."""
import json, re, sys, glob, os
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
H = json.load(open(os.path.join(ROOT, 'hours.json')))

def mins(t): h, m = t.split(':'); return int(h) * 60 + int(m)
def long(t):  # 6:30am, 7:00pm
    h, m = map(int, t.split(':')); ap = 'pm' if h >= 12 else 'am'; h = h % 12 or 12
    return '%d:%02d%s' % (h, m, ap)
def short(t):  # 6:30am, 7pm, 8am
    s = long(t); return s.replace(':00', '')

wk, sa = H['weekdays'], H['saturday']
T = r'\d{1,2}:\d{2}(?:am|pm)'
S = r'\d{1,2}(?::\d{2})?(?:am|pm)'

def fix_html(s):
    n = s
    # meta/short: Mon-Fri 6:30am-7pm, Sat 8am-5pm
    n = re.sub(r'Mon-Fri %s-%s, Sat %s-%s' % (S, S, S, S),
               'Mon-Fri %s-%s, Sat %s-%s' % (short(wk[0]), short(wk[1]), short(sa[0]), short(sa[1])), n)
    # table rows
    def row(label_re, rng):
        nonlocal n
        def rep(m):
            sep = ' &ndash; ' if '&ndash;' in m.group(2) else ' \u2013 '
            return m.group(1) + long(rng[0]) + sep + long(rng[1]) + m.group(3)
        n = re.sub(r'(%s</th><td>)([^<]*)(</td>)' % label_re, rep, n)
    row(r'Mon(?: &ndash; |\s*\u2013\s*)Fri', wk)
    row(r'Sat', sa)
    # prose: Monday through Friday, 6:30am to 7:00pm, and Saturday, 8:00am to 5:00pm
    n = re.sub(r'(Monday through Friday(?:,| from) )%s to %s(,? and |, and )(Saturday(?:,| from) )%s to %s' % (T, T, T, T),
               lambda m: '%s%s to %s%s%s%s to %s' % (m.group(1), long(wk[0]), long(wk[1]), m.group(2), m.group(3), long(sa[0]), long(sa[1])), n)
    # "from 6:30am on weekdays"
    n = re.sub(r'from %s on weekdays' % T, 'from %s on weekdays' % long(wk[0]), n)
    # JSON-LD openingHoursSpecification
    n = re.sub(r'("Friday"\s*\],\s*"opens": ")\d\d:\d\d(",\s*"closes": ")\d\d:\d\d', r'\g<1>%s\g<2>%s' % tuple(wk), n)
    n = re.sub(r'("dayOfWeek": "Saturday",\s*"opens": ")\d\d:\d\d(",\s*"closes": ")\d\d:\d\d', r'\g<1>%s\g<2>%s' % tuple(sa), n)
    return n

def day(v): return 'null' if v is None else '[%d,%d]' % (mins(v[0]), mins(v[1]))
def fix_status(s):
    sun = day(H['sunday'])
    hours = '{0:%s,1:%s,2:%s,3:%s,4:%s,5:%s,6:%s}' % (sun, day(wk), day(wk), day(wk), day(wk), day(wk), day(sa))
    s = re.sub(r'var HOURS=\{[^;]*\};', 'var HOURS=' + hours + ';', s, count=1)
    ov = ','.join("'%s':%s" % (d, day(v)) for d, v in sorted(H['special'].items()))
    s = re.sub(r'var OVERRIDES=\{[^;]*\};', 'var OVERRIDES={' + ov + '};', s, count=1)
    return s

changed = []
for p in sorted(glob.glob(os.path.join(ROOT, '*.html'))) + [os.path.join(ROOT, 'status.js')]:
    old = open(p, encoding='utf-8').read()
    new = fix_status(old) if p.endswith('status.js') else fix_html(old)
    if new != old:
        changed.append(os.path.basename(p))
        if '--check' not in sys.argv: open(p, 'w', encoding='utf-8').write(new)
print(('Out of date: ' if '--check' in sys.argv else 'Updated: ') + (', '.join(changed) or 'nothing (already in sync)'))
sys.exit(1 if changed and '--check' in sys.argv else 0)
