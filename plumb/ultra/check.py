from pathlib import Path
from playwright.sync_api import sync_playwright
import sys
from urllib.parse import urlsplit
url,out,*photos=sys.argv[1:]
study=photos[-1:]==['--study']
if study:photos.pop()
if urlsplit(url).hostname not in ('localhost','127.0.0.1') or len(photos)!=4:
 raise SystemExit('Supply a local URL, output directory, and four clockwise photos.')
out=Path(out)
out.mkdir(parents=True,exist_ok=True)
with sync_playwright() as p:
 b=p.chromium.launch(channel='chrome',args=['--enable-unsafe-swiftshader'])
 t=b.new_page(viewport={'width':1512,'height':965})
 t.on('pageerror',lambda e:print('ERROR',e))
 t.on('console',lambda m:print(m.type,m.text[:180]) if m.type=='error' else None)
 t.goto(url)
 t.locator('input[type=file]').first.set_input_files(photos)
 if study:t.get_by_role('checkbox',name='Study 01',exact=False).check(timeout=120000)
 t.get_by_text('Build room from 4 photos',exact=True).click(timeout=120000)
 print('building')
 btn=t.get_by_text('Ultra render',exact=True)
 btn.wait_for(timeout=300000)
 print('textures',t.get_by_text('Photo textures',exact=True).get_attribute('title'))
 t.wait_for_timeout(2300)
 for i in range(2):
  if i:
   stage=t.locator('canvas.stage-canvas');bb=stage.bounding_box()
   x=bb['x']+bb['width']/2;y=bb['y']+bb['height']/2
   t.mouse.move(x,y);t.mouse.down();t.mouse.move(x+bb['height']*.75,y-20,steps=12);t.mouse.up();t.wait_for_timeout(1100)
  btn.click()
  print('submitted',i)
  image=t.get_by_alt_text('Ray-traced room')
  for j in range(350):
   t.wait_for_timeout(2000)
   if image.count():break
   if j%10==0:print(t.locator('body').inner_text()[:360])
   if t.get_by_text('Ultra failed.',exact=False).count():raise RuntimeError('failed')
  image.evaluate('(e)=>e.decode()')
  print('Job directory name',image.get_attribute('src').split('/')[-2])
  (out/'empty.json').write_text(t.evaluate("JSON.stringify({...JSON.parse(localStorage.getItem('plumb.v2')).room,cleared:undefined})"))
  t.screenshot(path=out/f'ultra{i}.png')
  t.get_by_text('Back to 3D').click();t.wait_for_timeout(650)
  t.locator('canvas.stage-canvas').screenshot(path=out/f'live{i}.png')
 b.close()
