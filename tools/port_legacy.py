#!/usr/bin/env python3
"""One-time port of the old hand-written HTML pages into Astro fragments.
Reads the old pages from a folder, writes src/fragments/<slug>/ and src/data/pages.json.
Kept for reference; it is not part of the build."""
import json, os, re, sys
SRC = sys.argv[1]
OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'src')

CONTENT = ['alterations','comforter-curtain-cleaning','dry-cleaners-crosby-tx','dry-cleaners-highlands-tx',
  'dry-cleaners-mont-belvieu-tx','dry-cleaning','garth-rd','hwy-146','leather-suede-cleaning','shirt-laundry',
  'wash-and-fold','privacy-policy']
DOC = ['comforter-release','curtain-drapery-release','heavy-spots-stains-release','suede-leather-release',
  'wedding-gown-release','house-keeping','terms-and-conditions']
APP = ['wedding-gown-preservation','reviews','survey','pickup-and-delivery']
BARE = ['review']

SKELETON = {':root','*','html','body','a',':focus-visible','header','.bar','.brand img','.bar a.home',
  '.bar a.home:hover','main','h1','.lead','footer','footer p','footer a','.skip','.skip:focus'}

def split_rules(css):
    """Top-level CSS rules as (prelude, body) pairs; body may contain nested rules."""
    out, i, n = [], 0, len(css)
    while i < n:
        j = css.find('{', i)
        if j < 0: break
        depth, k = 1, j + 1
        while k < n and depth:
            if css[k] == '{': depth += 1
            elif css[k] == '}': depth -= 1
            k += 1
        out.append((css[i:j].strip(), css[j+1:k-1]))
        i = k
    return out

def strip_css(css):
    keep = []
    for pre, body in split_rules(css):
        if pre.startswith('@media') or pre.startswith('@supports'):
            inner = strip_css(body)
            if inner.strip(): keep.append(pre + '{' + inner + '}')
        elif pre.startswith('@'):
            keep.append(pre + '{' + body + '}')
        else:
            sels = [s.strip() for s in pre.split(',')]
            sels = [s for s in sels if s not in SKELETON and not re.match(r'^(header|footer)\b', s)]
            if sels: keep.append(','.join(sels) + '{' + body + '}')
    return '\n'.join(keep)

def esc_braces(html):
    return html  # fragments are rendered with set:html, so braces are safe

pages = {}
for f in sorted(os.listdir(SRC)):
    slug = f[:-5]
    if not f.endswith('.html') or slug not in CONTENT + DOC + APP + BARE: continue
    s = open(os.path.join(SRC, f), encoding='utf-8').read()
    head = s[s.index('<head>')+6:s.index('</head>')]
    styles = re.findall(r'<style>([\s\S]*?)</style>', head)
    head = re.sub(r'<style>[\s\S]*?</style>', '', head)
    head = re.sub(r'<script>\(function\(\)\{var m=new Date\(\)\.getMonth\(\)[\s\S]*?</script>', '', head)
    head = re.sub(r'<meta (charset|name="viewport"|name="theme-color")[^>]*>\n?', '', head)
    head = re.sub(r'<link rel="(icon|apple-touch-icon)"[^>]*>\n?', '', head)
    head = re.sub(r'\n\s*\n', '\n', head).strip()
    body = s[s.index('<body'):]
    m = re.search(r'<main[^>]*>([\s\S]*)</main>', body)
    main = m.group(1)
    before, after = body[:m.start()], body[m.end():]
    pre = ''
    nav = re.search(r'<nav class="snav"[\s\S]*?</nav>', before)
    if nav: pre = nav.group(0)
    scripts = [x for x in re.findall(r'<script[\s\S]*?</script>', after)
               if 'status.js' not in x and 'announcements.js' not in x]
    variant = 'content' if slug in CONTENT else 'doc' if slug in DOC else 'app' if slug in APP else 'bare'
    rec = {'variant': variant}
    css = '\n'.join(styles)
    if variant == 'content':
        css = ''
    elif variant == 'bare':
        rec['post'] = True
        post = re.search(r'<footer[\s\S]*?</footer>', after)
        bar = '<div class="bar"></div>' if '<div class="bar"></div>' in before else ''
        open_dir = os.path.join(OUT, 'fragments', slug); os.makedirs(open_dir, exist_ok=True)
        open(os.path.join(open_dir, 'post.html'), 'w').write(post.group(0) if post else '')
        pre = bar
        css = re.sub(r':root\{[^}]*\}', '', css)
    else:
        css = strip_css(css)
    if variant in ('content', 'doc'):
        h = re.search(r'\s*<h1[^>]*>([\s\S]*?)</h1>', main)
        rec['heroTitle'] = h.group(1).strip(); main = main[:h.start()] + main[h.end():]
        l = re.match(r'\s*<p class="lead">([\s\S]*?)</p>', main)
        if l:
            rec['heroLead'] = l.group(1).strip(); main = main[l.end():]
        rec['crumb'] = re.sub(r'<[^>]+>', '', rec['heroTitle'])
    d = os.path.join(OUT, 'fragments', slug); os.makedirs(d, exist_ok=True)
    open(os.path.join(d, 'head.html'), 'w').write(head + '\n')
    open(os.path.join(d, 'main.html'), 'w').write(main.strip() + '\n')
    if css.strip(): open(os.path.join(d, 'page.css'), 'w').write(css + '\n'); rec['css'] = True
    if scripts: open(os.path.join(d, 'scripts.html'), 'w').write('\n'.join(scripts) + '\n'); rec['scripts'] = True
    if pre: open(os.path.join(d, 'pre.html'), 'w').write(pre + '\n'); rec['pre'] = True
    pages[slug] = rec
json.dump(pages, open(os.path.join(OUT, 'data', 'pages.json'), 'w'), indent=1)
print(len(pages), 'pages ported')
