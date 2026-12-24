"""Build the Party browser from the unmodified v0.4.2 tree and small checked edits."""
import csv
import json
from pathlib import Path
import re
import shutil
from screens import replace, section, lobby, room, votes, themes, stickers
from prepare import BUILD, ROOT, SOURCE

SITE = BUILD/'site'

def adapt(name,s):
    if name=='index.html':
        s=section(s,'  <link rel="manifest"', '  <link rel="icon"', '')
        s=section(s,'  <!-- Web fonts:', '  <!-- Self-hosted', '')
        s=replace(s,'  <link rel="stylesheet" href="/fonts/fonts.css" />','')
        s=replace(s,'  <script src="/js/boot.js"></script>','')
        s=replace(s,'</head>','  <link rel="stylesheet" href="/pm.css" />\n</head>')
        s=replace(s,'src="/js/main.js"','src="/boot-party.js"')
    if name=='js/main.js':
        s=replace(s,"  net.on('m.emote', (msg) => {",'''  window.addEventListener('party-event', ({detail:p}) => {
    const room = store.get().room;
    if (p.type === 'reaction' && room?.inMatch && room.seats[p.seat])
      net._emit('m.emote',{ playerId:room.seats[p.seat].playerId, id:p.id });
  });
  net.on('m.emote', (msg) => {''')
        s="import { Entry, Knockout, VoteOverOverlays } from '/party.js';\n"+s
        s=section(s,'const SCREENS =','/** Copy of a server', 'const SCREENS = {title:Entry, lobby:Entry, room:RoomScreen, game:GameScreen};\n\n')
        s=replace(s,'  const Screen = SCREENS[route] || LobbyScreen;',"""  const out=useStore(s=>s.partyEliminated);
  const Screen = out ? Knockout : (SCREENS[route] || Entry);""")
        s=replace(s,'RoomScreen, TrustedNotice','RoomScreen')
        # The web lobby's deep links must never trigger a join or save a room code.
        s=section(s,'import { LobbyScreen,', '\n','')
        s=section(s,'import { CoveredVersionVote }', '\n','')
        s=section(s,'const JOIN_DELAY_MS =', '\n','')
        s=section(s,'function clearRoomParam()', '// ---- net', '')
        s=section(s,'let joinTimer =', '/** The rehearsal installer', '')
        s=section(s,'function clearPendingJoin()', '/** End the post-resume', '')
        s=replace(s,'  schedulePendingJoin();','')
        s=section(s,'  // Entering (title', '    // in a room (co-op', '  store.subscribe((s, prev) => {\n')
        s=section(s,"/** The room's version vote above", '// ---- boot', '')
        s=section(s,"  if (room.mode === 'coop' && typeof room.code", '\n','')
        s=replace(s,'  identity.saveToken(msg.token);','')
        s=replace(s,'  identity.saveName(name);','')
        for component in ['TrustedNotice','ConnectionBanner','ReleaseNotesHost','LobbyPluginHost']:
            s=replace(s,'    <${'+component+'} />','')
        s=section(s,'  // Hashed art a player imported.', '  wireNet();',"""  store.set({ session: { entered: true } });
  net.on('pm.eliminated', event=>store.set({ partyEliminated:event.round }));
""")
        s=replace(s,'  installLobbyPlugins({ net, toast });','')
        s=replace(s,'  installLobbyMedia();','')
        s=section(s,'  // A bot prep', '  // Audio:', '')
        s=section(s,'  const connectWhenReady =', '  // the language (and',"""  const connectWhenReady = (async()=>{
    if (window.party.offline) {
      const info=await (await fetch('/offline.json')).json();

      net._emit('welcome',info);
      return;
    }
    net.setName('PM');
  })();
""")
        s=section(s,'  // the start-up version', '\n}\n\nboot().catch',"""  globalThis.__SP__ = { store, net, data, version: 1 };
  window.party.mounted=true;window.party.send({type:'mounted'});""")
        s=replace(s,"  console.error('[app] boot failed', err);","  console.error('[app] boot failed', err);window.party.send({type:'failed'});")
    if name=='js/net.js':
        s=replace(s,'export const HELLO_TIMEOUT_MS = 8000;', 'export const HELLO_TIMEOUT_MS = 40000;')
        s=replace(s,'      const bad = validateC2S(msg);',"      const bad = ['pm.confirm','pm.propose','pm.vote'].includes(t) ? null : validateC2S(msg);")
        s=section(s,'export const identity = createIdentity(', '/** Browser connection singleton',"""export const identity = {
  init:async()=>{}, wasEntered:()=>true, rememberMatch:()=>{}, saveToken:()=>{}, saveName:()=>{},
  loadName:()=>null, getToken:()=>null, setEntered:()=>{}, rejectToken:()=>{}, clearToken:()=>{}
};

""")
        s=s[:s.index('export const net = new Net(')]+"""export const net = new Net({WebSocket:window.party.Socket,p2p:{enabled:false}});
"""
    if name=='js/content.js':
        s=section(s,'  const tell = (cs, ok) => {', '  const idle = {',"""  // Local version data. There is no asset handshake with PM.
  const tell = () => {};
""")
    if name=='js/screens/lobby.js': return lobby(s)
    if name=='js/screens/room.js': return room(s)
    if name=='js/screens/themeScreen.js': return themes(s)
    if name=='js/ui/emotes.js': return stickers(s)
    if name=='js/ui/versionVote.js': return votes(s)
    if name=='js/ui/versionPicker.js':
        s=section(s,'    <p class="verpick__lead">','    <ul ref=', '')
    if name=='js/ui/components.js':
        s=replace(s,"export function AvatarFrame({ name", "export function AvatarFrame({ pmSeat, name")
        s=replace(s,'<div class="avatar__img">',
                  """<div class="avatar__img" data-pm-art=${pmSeat == null ? undefined : 'seat:'+pmSeat}>""")
    if name=='js/ui/gameComponents.js':
        # An unassigned draft card uses the same PM skin. A chosen strategy
        # keeps its own icon, and past matches never borrow a live PM avatar.
        s=replace(s,'export function PlayerAvatar({ player,','export function PlayerAvatar({ draft, player,')
        s=replace(s,'<span class="pavatar__img">',
                  """<span class="pavatar__img" data-pm-art=${draft && !src && player?.connected !== false ? 'seat:'+player.seat : undefined}>""")
    if name=='js/screens/bandDraft.js':
        s=replace(s,'<${PlayerAvatar} player=${p}', '<${PlayerAvatar} draft player=${p}')
    if name=='js/screens/game.js':
        s=replace(s,'<${AiTakeoverPanel} />','')
        s=replace(s,'onSend=${(id) => actions.emote(id)} ','')
        s=replace(s,"net.request('g.watch', { fieldId: field.fieldId, ...(who ? { playerId: who } : {}) })","net.request('state.resync', {})")
    if name=='js/ui/teamPanel.js':
        s=section(s,'  const click = (p, self) => {','  return html`<aside ref=${aside}',"""  const click = (p,self) => { if (!self) toggleFly(p); };
  const dblClick = () => {};
""")
    if name=='js/ui/themeSettings.js':
        s=section(s,'        <${Button} variant="ghost" size="sm" disabled=${busy} onClick=${() => zipRef', '      </span>', '')
        s='\n'.join(line for line in s.split('\n') if 'type="file"' not in line)
        s=s.replace("${t('主题包只保存在这台设备的浏览器里，不会上传，其他玩家看不到，也不改变对局。')}","${window.party.text('stronghold.note.themes')}")
    if name=='js/audio.js':
        s=replace(s,"const allowChinese = lang === 'cn' || downloadVoiceLanguages(voiceDownloadStore.get(), charId, audio).includes('cn');",
                  'const allowChinese = true;')
    if name=='js/voicePrefs.js':
        s=replace(s,"['cn', 'jp', 'en', 'kr']","['cn', 'en']")
        s=replace(s,"[...VOICE_LANGS, 'native']","[...VOICE_LANGS]")
        s=replace(s,"{ jp: 'voiceJp', en: 'voiceEn', kr: 'voiceKr', native: 'voiceNative' }","{ en: 'voiceEn' }")
        s=section(s,'  if (audio == null)', '  const global =', """  if (VOICE_PICKS.includes(own) && (!audio || hasTree(audio, charId, own))) return own;
""")
        s=replace(s,"if (global === 'cn' || hasTree", "if (!audio || global === 'cn' || hasTree")
    if name=='js/ui/gameLogic/settings.js':
        s=replace(s,'voiceNative: r.voiceNative === true,','voiceNative: false,')
    if name=='js/ui/operatorVoice.js':
        s=replace(s,"${t('仅保存在此浏览器。未把中文列入下载时，缺句不再请求中文。')}","${window.party.text('stronghold.media.fallback')}")
        s=section(s,"  if (hasTree(audioManifest, charId, 'native'))", "  if (saved &&", '')
    if name=='js/ui/settings.js':
        s=section(s,'      <p class="set-hint" data-testid="classic-ui-hint"', '</p>',
                  """      <p class="set-hint" data-testid="classic-ui-hint">${window.party.text('stronghold.note.classic')}""")
        s=section(s,'          <button type="button" class=${s.voiceNative', '        </div>', '')
        s=section(s,"    { id: 'watchDuringBattle',","    { id: 'prepDeployFold',",'')
        s=section(s,"    { id: 'language',","    { id: 'bgm',",'')
        s=section(s,"    { id: 'wakeLock',","    { id: 'quality',",'')
        s='\n'.join(line for line in s.split('\n') if not line.startswith("  { id: 'resources',") and '改变玩法的插件对局在 Worker' not in line)
        s=section(s,"    { id: 'uiPlugins',","    { id: 'inputHint',",'')
    if name=='js/screens/loadout.js':
        s=replace(s,"export function LoadoutButton({ from,", "export function LoadoutButton({ from, disabled = false,")
        s=replace(s,'data-testid="loadout-open"', 'data-testid="loadout-open" disabled=${disabled}')
        s=section(s,'  const ioDownload = () =>','  const ioFile = async',"""  const ioKind = ioOwn ? 'ownership' : ioDiy ? 'diy' : 'loadout';
  const ioDownload = () => window.party.transfer(ioKind,ioText);
  const ioPick = () => window.party.transfer(ioKind).then(f=>f && ioFile({currentTarget:{files:[f]}}));
""")
        s=replace(s,"${t('下载文件')}","${window.party.text('stronghold.action.export')}")
        s=replace(s,"${t('选择文件')}","${window.party.text('stronghold.action.import')}")
    if name=='js/screens/stats.js':
        s=section(s,"      downloadText(exportFilename()", "    } catch (err)", """      window.party.transfer('records',JSON.stringify(payload));
""")
        s=replace(s,"onClick=${() => fileRef.current?.click()}","onClick=${()=>window.party.transfer('records').then(f=>f && doFile({currentTarget:{files:[f]}}))}")
        s=section(s,"      if (!store.get().me.name && name) {","      reload();","")
        s=s.replace("${t('本机记录：只保存在这个浏览器里')}","${window.party.text('stronghold.note.saved')}")
    if name=='js/ui/matchChrome.js':
        s=section(s,'export async function quitMatch()', '/** Full-screen "AI', """export async function quitMatch() {
  if (!store.get().match.result) recordQuit(store.get());
  window.party.exit();
}
export function ExitModal({open,onClose}) {
  const tr=window.party.text;
  return html`<${Modal} open=${open} onClose=${onClose} tone="red" title=${tr('stronghold.action.leave')}
    width="6.8rem" actions=${html`<${Button} variant="secondary" onClick=${onClose}>${t('取消')}<//>
      <${Button} variant="danger" icon="exit" onClick=${quitMatch}>${tr('stronghold.action.leave')}<//>`}>
    <div class="exitm"><p>${tr('stronghold.note.leave')}</p></div>
  <//>`;
}

""")
    if name=='js/screens/settle.js':
        s=replace(s,'  const back = () => store.set({ match: emptyMatch() });','  const back = window.party.exit;')
        s=replace(s,"hasRoom ? t('返回同盟') : t('返回大厅')","window.party.text('stronghold.action.leave')")
    return s

def localize():
    for lang in ['zh','en']:
        with (ROOT/'localization'/f'{lang}.csv').open(encoding='utf-8-sig') as f:
            table=dict(list(csv.reader(f))[1:])
        for file in [*(ROOT/'web').glob('*.js'),ROOT/'scripts/screens.py',ROOT/'scripts/client.py']:
            for key in re.findall(r"""['"](stronghold\.[a-z_]+\.[a-z_]+)['"]""",file.read_text(encoding='utf-8')):
                if key not in table: raise ValueError(f'{file.name} missing {lang} translation for {key}')
        (SITE/f'{lang}.json').write_text(json.dumps(table,ensure_ascii=False),encoding='utf-8')

def selected_media(media,site):
    if len(media)!=39429:raise ValueError('Missing release media')
    groups=json.loads((site/'data/local-assets.json').read_bytes())['groups']
    active={item['path'].lstrip('/') for group in groups.values() for item in group.values() if item.get('path')}
    redundant={p for p in media if p.endswith('.png') and p not in active
               and p[:-3]+'webp' in active and p[:-3]+'webp' in media}
    if len(redundant)!=121:raise ValueError('Check the WebP replacements')
    for path in site.rglob('*'):
        if path.suffix not in {'.json','.js','.mjs','.css','.html'}:continue
        refs=set(re.findall(rb'assets/local/[^"\s\\]+?\.png',path.read_bytes()))
        if redundant.intersection(x.decode() for x in refs):
            raise ValueError('Reference to removed PNG in '+str(path))
    kept={p:v for p,v in media.items() if p not in redundant and (
        not p.startswith('assets/audio/voice/') or p.split('/')[3] in ('cn','en'))}
    if len(kept)!=31626:raise ValueError('Check voice inventory')
    return kept

def assemble():
    if SITE.exists():shutil.rmtree(SITE)
    SITE.mkdir(parents=True)
    for root,subdir in [(BUILD/'stock',''),(BUILD/'generated',''),(ROOT/'web',''),
                        (SOURCE/'data','data'),(SOURCE/'shared','shared'),(SOURCE/'server/sim','sim')]:
        if not root.is_dir():raise FileNotFoundError(root)
        for path in root.rglob('*'):
            if not path.is_file(): continue
            name=Path(subdir,path.relative_to(root)).as_posix()
            if name in {'sw.js','manifest.json','sim/nodeData.js','vendor/acorn.mjs','vendor/ses.umd.js'}:continue
            if subdir in ['sim','shared'] and path.suffix!='.js':continue
            out=SITE/name
            out.parent.mkdir(exist_ok=True,parents=True)
            if root==BUILD/'stock' and path.suffix in ['.js','.html']:
                text=path.read_bytes().decode()
                adapted=adapt(name,text)
                out.write_bytes(adapted.encode())
            else: shutil.copyfile(path,out)
    localize()
    # Keep the simulation inputs intact. Only the browser uses this voice map.
    manifest=SITE/'data/assets.json'
    def dubs(obj):
        return {k:v for k,v in obj.items() if k not in {'voiceJp','voiceKr','voiceNative','voiceNativeLangType'}}
    assets=json.loads(manifest.read_bytes(),object_hook=dubs)
    manifest.write_bytes(json.dumps(assets,ensure_ascii=False,separators=(',',':')).encode())
    media=selected_media(json.loads((BUILD/'media.json').read_bytes()),SITE)
    (BUILD/'media.tsv').write_bytes(''.join(f'{name}\t{size}\t{digest}\n' for name,(size,digest) in sorted(media.items())).encode())
    packs=[]
    for p in sorted((SITE/'i18n').glob('*.json')):
        meta=json.loads(p.read_bytes())['_meta']
        lang=meta['lang']
        files={'ui':'/i18n/'+p.name}
        if (SITE/'data/i18n'/p.name).exists(): files['data']='/data/i18n/'+p.name
        packs.append({**meta,'id':'lang-'+lang.lower(),'files':files})
    (SITE/'packs').mkdir(exist_ok=True)
    (SITE/'packs/index.json').write_text(json.dumps({'version':1,'packs':packs}),encoding='utf-8')
    print('Assembled browser in',SITE)

if __name__=='__main__': assemble()
