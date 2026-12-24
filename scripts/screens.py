"""Keep the v0.4.2 screen components. Adapt their actions to a fixed PM roster."""

def replace(text, old, new):
    if text.count(old)!=1: raise ValueError(f'Expected one match for {old!r}')
    return text.replace(old,new)

def section(text,start,end,new):
    i=text.index(start)
    j=text.index(end,i+len(start))
    return text[:i]+new+text[j:]

def lobby(s):
    # Keep the actual season hub, both protocol pickers and all local tools.
    # PM owns joining, so omit the web alliance flow and replace the mode tiles.
    s="import { useLoaded } from '/setup.js';\n"+s[s.index('import { useEffect,'):]
    s=replace(s,'{ AchievementDialog, useStatsOpen }','{ AchievementDialog, useStatsOpen, openStats }')
    for unused in ['RadarScene, CreateArt','PwaInstallButton,','net, identity','NoticesButton','LobbyPluginTag']:
        s=section(s,'import { '+unused, '\n', '')
    s=section(s,'const CODE_RE =', 'const FALLBACK_TIPS', '')
    s=section(s,'/**\n * One of the two entries', "/**\n * The hub's top-left", '')
    s=replace(s,'<${LoadoutButton} from="lobby"','<${LoadoutButton} from="lobby" disabled=${!loaded}')
    s=section(s,'/**\n * 选择同盟方式 (laid out','  const [sweepOpen,',"""export function LobbyScreen({children}) {
  useData('config', 'assets', 'local');
  const classicUi = useSettings().classicUi === true;
  const version = useStore(lobbyVersion);
  const loaded = useLoaded(version);
""")
    s=section(s,'  const [coarse]', '  const season = seasonOf(version);','')
    s=section(s,'  // the official picker belongs', '  useEffect(() => { if (!extras)', '')
    s=section(s,'  const regLadder =', '  return html`<div class="screen lobby-screen', '')
    s=replace(s,"onClick=${backToTitle} title=${t('返回标题')}","onClick=${window.party.exit} title=${t('返回')}")
    for component in ['PingPill','NoticesButton','LobbyMediaButton','PwaInstallButton','LobbyPluginTag','ResumeMatchButton']:
        s=section(s,'<${'+component+'}', '\n','')
    s=section(s,'        <${HubTile} icon="key"', '\n',"""        <${HubTile} icon="chart" label=${t('统计数据')} en="RECORDS" testId="hub-records" onClick=${openStats} />""")
    s=section(s,'      ${official ? html`<${RegulationEntries}', '    </main>', '      ${children}\n')
    return section(s,'    ${allyOpen ?', '    ${sweepOpen ?', '')

def room(s):
    # Use the original layout and card selection logic on both routes.
    s="""import { FormatSwitch, PartyName, SetupStatus, useLoaded, useSetup } from '/setup.js';
import { EmoteWheel as StickerButton, EmoteBubble } from '../ui/emotes.js';
import { useReaction } from '/stickers.js';
"""+s[s.index('import { useEffect,'):]
    for unused in ['TestMark','copyText','SpectatorPill','hasScriptConsent,','net }','toast, toastError']:
        s=section(s,'import { '+unused, '\n', '')
    s=replace(s,"t('按博士编号自动分配')", "window.party.text('stronghold.note.automatic')")
    s=replace(s,"t('本房间版本 · {version}',", "window.party.offline ? versionLabel(version) : t('本房间版本 · {version}',")
    s=replace(s,'{ AI_LAST_PREF, difficultyInfo,', '{ difficultyInfo,')
    s=replace(s,'{ VersionVote, versionVoteOf }','{ VersionVote }')
    s=replace(s,'<${LoadoutButton} from="room"', '<${LoadoutButton} from="room" disabled=${!loaded}')
    s=section(s,'/**\n * Derived room facts', '/** A picker tile', '')
    s=section(s,'/**\n * One seat:', '  const [badArt,',"""function SeatCard({ seat, index, myId, portrait, portraitDefault, operator, onPickCard }) {
""")
    s=section(s,"  const coop = room.mode !== 'solo';",'    return html`<article class="seat seat--empty',"""  const flash = useRise(!!seat?.ready, 700);
  const sticker = useReaction(index);
  if (!seat) {
""")
    s=section(s,'        ${invitable', '        <span class="rseat__noinfo"', '')
    s=section(s,'  const consent =','    <span class="rseat__clip"',"""  const isMe = seat.playerId === myId;
  const state = seat.ready ? 'ready' : 'waiting';
  const lit = seat.ready;
  const art = seatArtSrc([portrait, portraitDefault], badArt);
  return html`<article class=${`seat rseat${isMe ? ' is-me' : ''}${art ? ' has-art' : ''}${lit ? ' is-lit' : ''}${flash ? ' is-flash' : ''} is-${state}`}
      data-pid=${seat.playerId} style=${`--i:${index}`}>
""")
    s=replace(s," ready=${state === 'ready'} offline=${offline}",' ready=${lit}')
    s=section(s,'        ${isHostSeat ?', '<button type="button" class="rseat__pick"', '        ${isMe ? html`')
    s=section(s,'        ${consent ?', '      <div class="rseat__low">', '      </div>\n')
    s=section(s,'${state === \'ready\' ? t(\'已就绪\')','</span>',"${lit ? t('已就绪') : t('准备中')}")
    s=section(s,'    ${seat.isBot && facts.isHost','    <div class="rseat__plate">', '')
    s=replace(s,'    <div class="rseat__plate">','''    ${sticker && html`<${EmoteBubble} key=${sticker.at} class="pm-seat-bubble" id=${sticker.id} />`}
    <div class="rseat__plate">''')
    s=replace(s,'size="sm" name=${seat.name} seat=${index} bot=${seat.isBot}', 'size="sm" name=${seat.name} seat=${index} pmSeat=${index}')
    s=section(s,'${botPrefix ?', 'seat.name ||', '${')
    s=section(s,'${seat.isBot ? \'AUTONOMOUS UNIT\'', '</small>', '#${window.party.me.appearance[index].shortId}')
    # Only the time option applies to a private, human-only room.
    s=section(s,'/** 观战席:', 'function SoloUnlimitedToggle', '')
    s=section(s,'/** The 「AI 队友', '  useEffect(() => {\n    const away',"""function RoomOptions({ soloOption, busy, onSoloUnlimited, onClose }) {
  const title = t('模拟设置');
""")
    s=section(s,'    ${soloOption ? null : html`', '  </div>`;\n}',"""    <${SoloUnlimitedToggle} option=${soloOption} busy=${busy} onToggle=${onSoloUnlimited} />
""")
    # Share the operator pool, outfit preferences and cross-season picker.
    s=section(s,'/** How long a version proposal', '  useData(\'chess\'',"""export function usePortraits(version) {
  const loaded = useLoaded(version);
""")
    s=section(s,'  // the room whose seats','  // the room wears its version',"""  const openCard = () => setPicking(true);
  const closeCard = () => setPicking(false);
  const pickCard = id => { setCard(id); closeCard(); };
  useEffect(closeCard, [version]);
  const picker = picking && html`<${CardPicker} current=${myCard} list=${cardList} others=${others}
    byChar=${cards.byChar} pending=${cards.pending} rosterState=${rosterState} roomVersion=${version}
    m=${data.get('assets')} localSkins=${localSkins} onPick=${pickCard} onClose=${closeCard} />`;
  return { loaded, cards, myCard, localSkins, otherSkins, picker, openCard };
}

export function RoomScreen() {
  const room = useStore(s => s.room);
  const me = useStore(s => s.me);
  const conn = useStore(s => s.connection);
  const versions = useStore(s => s.versions);
  const serverDefault = useStore(serverDefaultVersion);
  const curVersion = roomVersion(room);
  const { loaded, cards, myCard, localSkins, otherSkins, picker, openCard } = usePortraits(curVersion);
  const officialProto = useSettings().classicUi !== true && seasonOf(curVersion) === REGULATION_SEASON;
  const setup = useSetup(room);
  const { busy, locked, popup, setPopup, close, choice, setChoice } = setup;
  const online = conn.status === 'online';
  const coop = room.mode !== 'solo';
  const seats = normalizeSeats(room);
  const humans = seats.filter(Boolean);
  const single = humans.length === 1;
  const myReady = !!seats[window.party.me.you]?.ready;
  const ladder = room.modeId && loaded ? ladderModes(getConfig(),room.mode) : null;
  const info = room.modeId ? modeInfo(room.modeId) : difficultyInfo(room.mode, room.difficulty);
  const soloOpt = room.pm.timed && { on: !!room.soloUnlimited, editable: true };
  const soloBrief = soloTimeMsgid('brief', { timed: room.pm.timed, unlimited: room.soloUnlimited });
  const modeName = coop ? t('同盟模拟') : t('独立模拟');
  const tr = window.party.text;

""")
    s=replace(s,'${facts.seats.length}', '${seats.length}')
    s=s.replace("t('离开同盟')", "tr('stronghold.action.leave')")
    s=replace(s,"disabled=${busy === 'leave'} onClick=${leave}",'onClick=${window.party.exit}')
    s=section(s,'${modeName}${room.test','</b>', '${modeName}<${VersionTag} room=${room} class="rs-clock__ver" />')
    s=section(s,'        </div>\n        <${PluginTag}', '      </div>\n      <div class="rs-top__right">',"""          <${StickerButton} open=${popup === 'stickers'} onToggle=${on => setPopup(on ? 'stickers' : '')} />
        </div>
""")
    s=section(s,'        ${coop ? html`<div class="rs-key">', '      </div>\n    </header>', '        <${PartyName} />\n')
    s=replace(s,'facts.seats.map','seats.map')
    s=replace(s,'players: facts.occupied','players: humans')
    s=section(s,'index=${i} room=${room} facts=${facts}', '          portrait=${op', 'index=${i} myId=${me.playerId}\n')
    s=section(s,'onPickCard=${() => setPicking(true)}', ' />`;', 'onPickCard=${openCard}')
    s=section(s,'    <${SpectatorBar}', '    <footer class="room-bar', '    <${VersionVote} room=${room} />\n')
    s=section(s,'      <div class="rs-foot__left"', '      <div class="rs-foot__center">',"""      <div class="rs-foot__left"><${FormatSwitch} mode=${room.mode} onChange=${setup.changeFormat} /></div>
""")
    s=s.replace('facts.humans','humans').replace('facts.isReady(s)','s.ready').replace('facts.readyHumans','humans.filter(s => s.ready).length')
    s=replace(s,'${statusLine}', '<${SetupStatus} loaded=${loaded} single=${single} ready=${myReady} />')
    s=section(s,'class=${`rs-pill__diff', '<${DifficultyIcon}',"""class="rs-pill__diff" disabled=${locked || !loaded}
            onClick=${setup.openDifficulty} title=${t('更改模拟难度')}>""")
    s=section(s,'          ${versionCtl ?', 'aria-label=${t(\'游戏版本：',"""          <button type="button" class="rs-pill__ver" data-testid="room-version"
            disabled=${locked} onClick=${() => setPopup('version')} """)
    s=section(s,'</button><//>` : null}\n          ${aiLast', '        </div>\n      </div>\n      <div class="room-bar__right',"""</button>
          ${soloOpt && html`<button type="button" class="rs-pill__gear" disabled=${locked} onClick=${() => setPopup(popup === 'timer' ? '' : 'timer')}
            title=${t('模拟设置')} aria-label=${t('模拟设置')} aria-expanded=${popup === 'timer'}><${GearGlyph} /></button>`}
          ${soloOpt && popup === 'timer' && html`<${RoomOptions} soloOption=${soloOpt} busy=${busy}
            onSoloUnlimited=${setup.changeTimer} onClose=${close} />`}
""")
    return s[:s.index('        ${facts.isHost')]+"""        <${GoButton} label=${single ? t('开始模拟') : myReady ? tr('stronghold.action.cancel') : t('准备就绪')}
          ready=${single ? null : myReady} loading=${busy === 'ready'} disabled=${locked || !loaded}
          onClick=${() => setup.confirm(!myReady)} />
      </div>
    </footer>
    ${picker}
    ${popup === 'mode' && html`<${ProtocolSelect} roomMode=${room.mode}
      difficulty=${ladder ? room.difficulty : choice} onDifficulty=${setChoice} onClose=${close}
      onCreate=${setup.confirmDifficulty} busy=${busy ? 'create' : null} online=${online} action=${t('确认')}
      hint=${single ? '' : tr('stronghold.note.agree')} difficulties=${room.pm.modes.map(m=>m.difficulty)}
      ladder=${ladder} modeId=${ladder ? choice : null} onMode=${setChoice} season=${seasonOf(curVersion)} official=${officialProto} />`}
    ${popup === 'version' && html`<${VersionPicker} mode="room" versions=${versions} current=${curVersion}
      serverDefault=${serverDefault} roomMode=${room.mode} busy=${!!busy} note=${single ? null : tr('stronghold.note.agree')}
      onPick=${setup.changeVersion} onClose=${close} />`}
  </div>`;
}
"""


def votes(s):
    s="import { readVote as versionVoteOf, vote as submitVote } from '/setup.js';\n"+s[s.index('import { useEffect,'):]
    s=section(s,'/**\n * The room\'s open version vote', '/**\n * What the strip offers', '')
    s=section(s,'    host: room?.hostId', '    total: vote.voters', '')
    s=replace(s,'(facts.voter || facts.host)','facts.voter')
    s=replace(s,'${facts.host ?', '${facts.agreed ?')
    s=replace(s,"t('切换版本投票')","window.party.text('stronghold.name.match')")
    s=replace(s,'versionLabel(v.version)','v.label')
    s=section(s,'<span class="vervote__hint t-lo">','</span>',
              """<span class="vervote__hint t-lo">${window.party.text('stronghold.note.vote',v.proposer)}""")
    s=replace(s,'s.room && s.room.versionVote', 's.room?.pm?.ballot')
    s=replace(s,'room?.versionVote ?? null','room?.pm?.ballot ?? null')
    s=section(s,'  const id = facts.vote.id;', '  return html`<${VersionVoteView}', '')
    return s[:s.index('    onAgree=${() => send')]+"""    onAgree=${() => send(() => submitVote(room,true))}
    onDecline=${() => send(() => submitVote(room,false))}
    onCancel=${() => send(() => submitVote(room,false))} />`;
}
"""

def themes(s):
    s=section(s,'  const onZip = async', '  const apply = async', '')
    s=section(s,'    <input ref=${zipRef}', '  </div>`;', '')
    s=section(s,'      <button type="button" class="tscr__import"', '    </aside>', '')
    s=replace(s,'  const zipRef = useRef(null);','')
    return replace(s,'onImport=${() => zipRef.current?.click()} ','')


def stickers(s):
    # Keep the stock six-cell wheel, swiping, cooldown, focus and bubble art.
    s="import { pageCount, useStickerPage, StickerArt } from '/stickers.js';\n"+s
    s=section(s,'/** Neutral stand-in for a missing emote', '/**\n * Pop bubble', '')
    s=section(s,'/** Index of a theme', '/**\n * Page change for a finished', '')
    s=replace(s,'  const e = emoteInfo(id);\n  const style =', '  const style =')
    s=section(s,'    aria-label=${e ? t(e.label)', '  </div>`;', """    aria-label=${id} data-emote=${id}>
    <span class="ebubble__icon pm-reaction"><${StickerArt} id=${id} /></span>
""")
    s=section(s,'export function EmoteWheel(', "  const [dir,", """export function EmoteWheel({ open, onToggle, disabled = false }) {
  useData('local');
  const cooldownMs = 1200;
  const [page,setPage] = useState(0);
  const pages = pageCount();
  const items = useStickerPage(open,page);
  const label = window.party.text('stronghold.name.stickers');
""")
    s=replace(s,'const next = clampPage(to);','const next = Math.max(0,Math.min(pages-1,to));')
    s=replace(s,'setPage(lastThemeIndex()); ', '')
    s=replace(s,"      if (e.key === 'ArrowLeft'", """      if (e.key === 'Escape') live.current.onToggle(false);
      if (e.key === 'ArrowLeft'""")
    s=section(s,'    const e = emoteInfo(id);\n    const now', '    onToggle(false);',"""    const now = Date.now();
    if (cooling || disabled || cooldownLeft(lastSentAt, now, cooldownMs) > 0) return;
    lastSentAt = now;
    setCooling(true);
    window.party.send({type:'react',id});
""")
    s=replace(s,'  const theme = EMOTE_THEMES[clampPage(page)];','')
    s=replace(s,'page === EMOTE_THEMES.length - 1','page === pages - 1')
    s=replace(s,"cx('ewheel__btn',","cx('ewheel__btn pm-sticker-key',")
    s=replace(s,"${t('交流')}</span>", "${window.party.text('stronghold.action.stickers')}</span>")
    s=replace(s,'aria-haspopup="dialog" disabled=', 'aria-haspopup="dialog" aria-label=${label} title=${label} disabled=')
    s=replace(s,'role="dialog" aria-label=${t(\'交流\')}','role="dialog" aria-label=${label}')
    s=section(s,'        <div key=${theme.themeId}', '      </div>\n      <button type="button" class="ewheel__nav',"""        <div key=${page} class=${cx('ewheel__page pm-stickers', dir > 0 && 'is-from-right', dir < 0 && 'is-from-left', dx !== 0 && 'is-dragging')}
          style=${dx ? `transform:translateX(${dx}px)` : ''} role="group" aria-label=${label}>
          ${!pages && html`<p>${window.party.text('stronghold.note.empty')}</p>`}
          ${items.map(({id}) => html`<button key=${id} type="button" class="ewheel__item" aria-label=${id}
              disabled=${cooling || disabled} onClick=${() => send(id)}>
            <${StickerArt} id=${id} />
          </button>`)}
        </div>
""")
    s=replace(s,'page >= EMOTE_THEMES.length - 1','page >= pages - 1')
    return section(s,'      <div class="ewheel__dots"', '    </div>` : null}',"""      ${pages > 0 && html`<div class="ewheel__dots num">${page+1} / ${pages}</div>`}
""")
