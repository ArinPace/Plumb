"""Drive a dedicated String session. Input comes only from the server's normalized cart."""
import asyncio
import json
import os
import sys
import time
from urllib.parse import urlsplit

from browser_use import Browser


def drive(job):
    from browser_harness.helpers import goto_url, js, click_at_xy

    def visit(url):
        goto_url(url)
        target = urlsplit(url)
        for _ in range(28):
            time.sleep(.2)
            state = js("""(() => {
              if(!document.body) return null
              const text=document.title+' '+document.body.innerText.slice(0,1800)
              return {url:location.href,ready:document.readyState!=='loading',
                blocked:/access denied|request blocked|verify (?:that )?you are human|are you a robot|press\\s*(?:&|and)\\s*hold|before we continue|access to this page has been denied|unusual traffic|complete the captcha|sign in to continue|just a moment[.]+/i.test(text)}
            })()""")
            if not state:
                continue
            if state['blocked']:
                raise PermissionError()
            current = urlsplit(state['url'])
            if current.scheme == 'about' and current.path == 'blank':
                continue
            if current.hostname != target.hostname or current.scheme != 'https':
                raise PermissionError()
            if state['ready'] and current.path.rstrip('/') == target.path.rstrip('/'):
                return True
        return False

    actions = []
    for item in job['items']:
        if not visit(item['url']):
            actions.append('redirect')
            continue
        time.sleep(1.4)  # let the retailer hydrate its controls before clicking
        args = json.dumps(dict(path=urlsplit(item['url']).path, qty=item['qty'], pointer=True, variant=item.get('variantId')))
        for _ in range(24):
            time.sleep(.25)
            action = js('('+job['action']+')('+args+')')
            if action == 'blocked':
                raise PermissionError()
            if isinstance(action, dict):
                time.sleep(.18)
                confirm = js('('+job['action']+')('+args+')')
                if not isinstance(confirm, dict) or confirm.get('control') != action.get('control') or abs(confirm['x']-action['x']) > 2 or abs(confirm['y']-action['y']) > 2:
                    action = 'waiting'
                    continue
                click_at_xy(action['x'], action['y'])
                if action.get('control') == 'quantity':
                    action = 'waiting'
                    continue
                action = 'clicked'
                for _ in range(14):
                    time.sleep(.35)
                    if js('/added to (your )?(shopping )?(bag|cart)|view (bag|cart)|continue to (bag|cart)/i.test(document.body.innerText)'):
                        break
                break
            if action not in ('unavailable', 'waiting'):
                break
        actions.append(action if isinstance(action, str) else 'unavailable')
        text = js("document.body.innerText.slice(0,2400).toLowerCase()")
        if any(x in text for x in ('access denied','verify you are human','request blocked','unusual traffic')):
            raise PermissionError()
        if 'something went wrong' in text or 'unable to add' in text:
            return {'error':'rejected'}
    if not visit(job['cart']):
        return {'error':'cart'}
    if urlsplit(job['cart']).hostname == 'www.article.com' and any(it['qty'] > 1 for it in job['items']):
        time.sleep(.7)
        js('('+job['rows']+')('+json.dumps({'items':job['items'], 'adjust':True})+')')
        time.sleep(.8)
        if not visit(job['cart']):
            return {'error':'cart'}
    for _ in range(14):
        time.sleep(.32)
        rows = js('('+job['rows']+')('+json.dumps(job['items'])+')')
        if len(rows) >= len(job['items']):
            break
    if not rows and js('/(cart|bag) (is |looks )?empty|nothing in your (bag|cart)/i.test(document.body.innerText)'):
        actions = ['empty' if a == 'clicked' else a for a in actions]
    return {'rows': rows, 'actions': actions}


async def main():
    job = json.load(sys.stdin)
    browser = Browser(cdp_url=job.pop('endpoint'), live_view=False)
    try:
        os.environ.update(await browser.start())
        print('PLUMB_STARTED', flush=True)
        result = await asyncio.to_thread(drive, job)
    except PermissionError:
        result = {'error':'blocked'}
    except Exception as err:
        result = {'error':'driver', 'category':type(err).__name__}
    finally:
        await browser.stop()
    print('PLUMB_RESULT ' + json.dumps(result), flush=True)


if __name__ == '__main__':
    asyncio.run(main())
