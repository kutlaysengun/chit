import re,json,subprocess,threading,http.server,os,time,base64
from playwright.sync_api import sync_playwright
hd=json.load(open('vercel.json'))['headers'][0]['headers']
class H(http.server.SimpleHTTPRequestHandler):
  def __init__(s,*a):super().__init__(*a,directory='public')
  def do_GET(s):
    if s.path[:3] in('/p/','/r/') or s.path in('/swap','/pool'):s.path='/index.html'
    super().do_GET()
  def end_headers(s):
    for x in hd:s.send_header(x['key'],x['value'])
    super().end_headers()
  def log_message(s,*a):pass
srv=http.server.ThreadingHTTPServer(('127.0.0.1',8123),H);threading.Thread(target=srv.serve_forever,daemon=True).start()
def curl(url,body=None):
  c=['curl','-sS','-m','20',url]
  if body:c+=['-H','content-type: application/json','--data-raw',body]
  return subprocess.run(c,capture_output=True,text=True).stdout
def rpc(m,*p):return json.loads(curl('https://rpc.testnet.qms.finance',json.dumps(dict(jsonrpc='2.0',id=1,method=m,params=p))))['result']
# find a real plain transfer
n=int(rpc('eth_blockNumber'),16);t=None
for i in range(1,40):
  b=rpc('eth_getBlockByNumber',hex(n-i),True)
  t=next((x for x in b['transactions'] if x['input']=='0x' and int(x['value'],16)>0 and x['to']),None)
  if t:break
ts=int(b['timestamp'],16);print('real tx',t['hash'],int(t['value'],16)/1e18)
v=int(t['value'],16);amt=(str(v).zfill(19)[:-18]+'.'+str(v).zfill(19)[-18:]).rstrip('0').rstrip('.')
def code(a=amt,at=ts-30,note='Dinner on Friday'):return base64.urlsafe_b64encode(json.dumps([1,t['to'],a,at,note]).encode()).decode().rstrip('=')
WAL="""window.log=[];let ch='0x1';window.ethereum={request:async({method,params})=>{log.push([method,params]);
if(method=='eth_requestAccounts')return['%s'];if(method=='eth_chainId')return ch;
if(method=='wallet_switchEthereumChain'){if(!window.added){const e=new Error('unknown');e.code=4902;throw e}ch=params[0].chainId;return null}
if(method=='wallet_addEthereumChain'){ch=params[0].chainId;return null}
if(method=='eth_sendTransaction'){if(window.reject){const e=new Error('no');e.code=4001;throw e}return '%s'}}}"""%(t['from'],t['hash'])
explorer={'mode':'real'}
def route(r):
  u=r.request.url
  if 'qmsscan' in u and explorer['mode']=='none':return r.fulfill(json={'items':[],'next_page_params':None},headers={'access-control-allow-origin':'*'})
  if r.request.method=='OPTIONS':return r.fulfill(status=204,headers={'access-control-allow-origin':'*','access-control-allow-headers':'*'})
  r.fulfill(body=curl(u,r.request.post_data),content_type='application/json',headers={'access-control-allow-origin':'*'})
B='http://127.0.0.1:8123'
with sync_playwright() as p:
  br=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox'])
  def page(w=390,hh=844,wal=True):
    c=br.new_context(viewport={'width':w,'height':hh},device_scale_factor=1.5);c.route(re.compile('^https://'),route)
    if wal:c.add_init_script(WAL)
    g=c.new_page();g.on('console',lambda m:print('  console',m.type,m.text) if m.type in('error','warning') else None);g.on('pageerror',lambda e:print('  PAGEERR',e));return g
  over=lambda g:g.evaluate('document.documentElement.scrollWidth-innerWidth')
  g=page();g.goto(B);g.wait_for_timeout(300);g.screenshot(path='test/1.png',full_page=True)
  g.click('text=Write the chit');print('errors:',g.locator('.err').all_inner_texts())
  g.click('text=Use my wallet address');g.wait_for_timeout(200);print('filled',g.input_value('#to'))
  g.fill('#to',t['to']);g.fill('#amount','12.5');g.fill('#note','Dinner <img src=x onerror=alert(1)>')
  explorer['mode']='none';g.click('text=Write the chit');g.wait_for_selector('text=Not paid yet');print('note safe',g.inner_text('.note'),g.locator('img').count(),'over',over(g))
  g.screenshot(path='test/2.png',full_page=True)
  g.click('text=Write another chit');g.wait_for_timeout(200);print('book',g.locator('.book li').all_inner_texts())
  g=page();g.goto(f'{B}/p/{code()}');g.wait_for_timeout(300);g.screenshot(path='test/3.png',full_page=True);print('over',over(g))
  g.evaluate('window.reject=true');g.click('.btn.main');g.wait_for_timeout(3000);g.wait_for_selector('text=You cancelled',timeout=3000);print('reject ok')
  g.evaluate('window.reject=false');g.click('.btn.main');g.wait_for_selector('.stamp',timeout=20000);g.wait_for_timeout(500)
  print('sent',[x for x in g.evaluate('log') if x[0]=='eth_sendTransaction'][-1],[x[0] for x in g.evaluate('log')]);g.screenshot(path='test/4.png',full_page=True);print(g.inner_text('dl'),'over',over(g))
  # --- ChitPay: a made-up transaction with a real-looking Paid event
  tx=[x for x in g.evaluate('log') if x[0]=='eth_sendTransaction'][-1][1][0];PAY='0xf8a77e4994391f0db5ea97e9ddcb25ff2530f2ba'
  assert tx['to']==PAY and int(tx['value'],16)==v and tx['data'][-40:]==t['to'][2:].lower(),tx
  rid='0x'+tx['data'][10:74];FH='0x'+'cd'*32;w=lambda a:'0x'+a[2:].lower().zfill(64);T0='0x37db9851b6c9a32f8ddcf4734e6526de7c85268ef735f7883ea70dc8a39c9c85'
  def fake(g,rid=rid,taken=False,log=True):
    def f(r):
      q=json.loads(r.request.post_data or '{}');m=q.get('method');H={'access-control-allow-origin':'*'}
      lg={'address':PAY,'topics':[T0,rid,w(t['from']),w(t['to'])],'data':hex(v),'transactionHash':FH}
      if 'module=logs' in r.request.url:return r.fulfill(json={'result':[lg] if log else []},headers=H)
      if 'qmsscan' in r.request.url:return r.fulfill(json={'items':[],'next_page_params':None},headers=H)
      if m=='eth_getTransactionByHash' and q['params'][0]==FH:return r.fulfill(json={'result':{'to':PAY,'from':t['from'],'value':hex(v)}},headers=H)
      if m=='eth_getTransactionReceipt' and q['params'][0]==FH:return r.fulfill(json={'result':{'status':'0x1','blockNumber':t['blockNumber'],'logs':[lg]}},headers=H)
      if taken and m=='eth_call' and q['params'][0]['data'][:10]=='0x24108273':return r.fulfill(json={'result':w(t['from'])},headers=H)
      route(r)
    g.route(re.compile('^https://'),f);return g
  g=fake(page());g.goto(f'{B}/p/{code()}/{FH}');g.wait_for_selector('text=the request number');print('contract receipt ok','over',over(g));g.screenshot(path='test/12.png',full_page=True)
  g=fake(page(),rid='0x'+'11'*32);g.goto(f'{B}/p/{code()}/{FH}');g.wait_for_selector('text=does not match');print('other request number rejected ok')
  g=fake(page());g.goto(f'{B}/r/{code()}');g.wait_for_selector('.stamp',timeout=20000);print('requester sees contract payment ok')
  g=fake(page(),taken=True);g.goto(f'{B}/p/{code()}');g.click('.btn.main');g.wait_for_selector('text=cannot be paid twice',timeout=20000);assert not g.locator('.btn.main').count();print('second payment refused ok',[x[0] for x in g.evaluate('log')]);g.screenshot(path='test/13.png',full_page=True)
  g=page();g.goto(f"{B}/p/{code('9999')}/{t['hash']}");g.wait_for_selector('text=does not match');print('mismatch ok')
  g.goto(f"{B}/p/{code(at=ts+500)}/{t['hash']}");g.wait_for_selector('text=does not match');print('old tx rejected ok')
  g.goto(f"{B}/p/{code()}/0x{'ab'*32}");g.wait_for_selector('text=Waiting for');print('unknown ok')
  g.goto(f'{B}/p/abc');g.wait_for_selector('text=not readable');print('bad link ok')
  explorer['mode']='real'
  g=page();g.goto(f'{B}/r/{code()}');
  try:g.wait_for_selector('.stamp',timeout=25000);print('auto detect via live explorer ok')
  except Exception:print('auto detect FAILED:',g.inner_text('.status'))
  g=page();g.goto(f'{B}/p/{code()}');g.click('.btn.main')
  try:g.wait_for_selector('text=Pay anyway',timeout=20000);print('double pay warning ok')
  except Exception:print('double warn FAILED',g.inner_text('main')[-200:])
  g=page(wal=False);g.goto(f'{B}/p/{code()}');g.click('.btn.main');print('no wallet',g.get_attribute('.help a','href')[:60])
  g=page(1200,900);g.goto(B);g.wait_for_timeout(300);g.screenshot(path='test/5.png')
  g=page(320,700);g.goto(f"{B}/p/{code('1234567.123456789')}");g.wait_for_timeout(200);print('320 over',over(g))
  g=page();g.goto(f'{B}/p/{code()}/{t["hash"]}');g.wait_for_selector('.stamp');g.evaluate("document.querySelector('.amount b').textContent='1234.56789';document.querySelector('.stamp').classList.add('below')");g.screenshot(path='test/6.png')
  # --- split bill
  explorer['mode']='none'
  g=page();g.goto(B);g.fill('#amount','10');g.select_option('#people','3');print('share',g.inner_text('.field [role=status]'));g.fill('#to',t['to']);g.fill('#note','Dinner on Friday');g.click('text=Write the chit');g.wait_for_selector('text=0 of 3 paid');g.screenshot(path='test/7.png',full_page=True);print('split over',over(g))
  sc=base64.urlsafe_b64encode(json.dumps([2,t['to'],amt,ts-30,'Dinner',2]).encode()).decode().rstrip('=')
  explorer['mode']='real'
  g=page();g.goto(f'{B}/r/{sc}');g.wait_for_selector('.tally .in',timeout=25000);print('tally',g.inner_text('.status'),'|',g.locator('.tally li').all_inner_texts())
  g=page();g.goto(f'{B}/p/{sc}');g.click('.btn.main');g.wait_for_selector('text=You already paid your share',timeout=25000);print('double share warning ok');g.screenshot(path='test/8.png',full_page=True)
  # --- trades: a stand-in wallet that shows a public address, returns a mined hash and never signs
  U=os.environ['CHIT_TEST_ADDRESS'] # any address with test tokens and a USDC pool share
  TW=WAL.replace(t['from'],U)
  def tpage(w=390):
    c=br.new_context(viewport={'width':w,'height':844},device_scale_factor=1.5);c.route(re.compile('^https://'),route);c.add_init_script(TW);g=c.new_page()
    g.on('pageerror',lambda e:print('  PAGEERR',e));g.on('console',lambda m:print('  console',m.text) if m.type=='error' else None);return g
  g=tpage();g.goto(B+'/swap');g.click('text=Connect wallet');g.wait_for_selector('text=Balance');g.fill('#pay','1');g.wait_for_selector('.quote .row');g.screenshot(path='test/9.png',full_page=True);print('swap',g.inner_text('.quote').replace('\n',' '),'over',over(g))
  g.evaluate('window.reject=true');g.click('.btn.main');g.wait_for_selector('text=You cancelled',timeout=20000);print('swap reject ok');g.evaluate('window.reject=false')
  g.wait_for_selector('.btn.main:enabled');g.click('.btn.main');g.wait_for_selector('.stamp',timeout=30000);print('swap done',g.inner_text('dl').replace('\n',' '),[x for x in g.evaluate('log') if x[0]=='eth_sendTransaction'][-1]);g.screenshot(path='test/10.png',full_page=True)
  g=tpage();g.goto(B+'/swap');g.click('text=Connect wallet');g.fill('#pay','99999');g.wait_for_selector('.quote .row');g.wait_for_selector('.btn.main:enabled');g.click('.btn.main');g.wait_for_selector('text=You need 99999',timeout=20000);print('too much ok:',g.inner_text('.status'))
  g.select_option('#from','USDC');g.fill('#pay','1');g.wait_for_timeout(2500);g.click('.btn.main');g.wait_for_timeout(9000);print('erc20 flow:',g.inner_text('.status'),[ (x[1][0]['to'],x[1][0]['data'][:10]) for x in g.evaluate('log') if x[0]=='eth_sendTransaction'])
  g=tpage();g.goto(B+'/pool');g.click('text=Connect wallet');g.wait_for_selector('.mine',timeout=25000);g.fill('#qms','1');g.wait_for_timeout(300);g.screenshot(path='test/11.png',full_page=True);print('pool',g.input_value('#tokamt'),g.inner_text('.quote').replace('\n',' '),g.inner_text('.mine p'),'over',over(g))
  g.click('text=Remove half');g.wait_for_timeout(9000);print('remove flow:',g.inner_text('.status'),[ (x[1][0]['to'],x[1][0]['data'][:10]) for x in g.evaluate('log') if x[0]=='eth_sendTransaction'])
  g=tpage(320);g.goto(B+'/pool');g.wait_for_timeout(800);print('320',over(g));g.goto(B+'/swap');g.wait_for_timeout(500);print('320',over(g))
