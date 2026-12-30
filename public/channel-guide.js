// 节目表、播放器时钟与原生回看共用 UTC+8 的播出时间。
const GUIDE_DAY = 86400;
let guideClockOffset = 0, guideView = null, replay = null;
const guideNow = () => Math.floor(Date.now() / 1000) + guideClockOffset;
const guideDayStart = at => Math.floor((at + 28800) / GUIDE_DAY) * GUIDE_DAY - 28800;
const broadcastStamp = at => new Date((Math.floor(at) + 28800) * 1000).toISOString();
const broadcastClock = (at, seconds = true) => broadcastStamp(at).slice(11, seconds ? 19 : 16);
const guideWeekday = new Intl.DateTimeFormat('zh-CN', { weekday: 'short', timeZone: 'Asia/Shanghai' });
const channelOffsets = new Map();

function channelOffset(id) {
  if (!channelOffsets.has(id)) {
    const seconds = LS.get('txtv_guide_offset_' + id, 0);
    channelOffsets.set(id, Number.isInteger(seconds) && Math.abs(seconds) < GUIDE_DAY ? seconds : 0);
  }
  return channelOffsets.get(id);
}

function showChannelOffset(seconds) {
  const minutes = Number((seconds / 60).toFixed(2));
  $('guideOffset').value = minutes;
  $('guideAdjustLabel').textContent = seconds ? '节目校时 ' + (minutes > 0 ? '+' : '') + minutes + ' 分' : '节目校时';
}

async function fetchChannelGuide(channel) {
  const result = await jget('api/channels/' + encodeURIComponent(channel.channelId) + '/guide');
  guideClockOffset = result.now - Math.floor(Date.now() / 1000);
  return result.days;
}

function programAt(days, at) {
  const start = guideDayStart(at);
  const day = days.find(d => d.start === start);
  if (!day?.programs.length) return null;
  for (let i = day.programs.length - 1; i >= 0; i--) {
    if (day.programs[i].at <= at) return day.programs[i];
  }
  const yesterday = days.find(d => d.start === start - GUIDE_DAY);
  return yesterday?.programs[yesterday.programs.length - 1] || null;
}

function guideMessage(message, retry) {
  const text = document.createElement('p');
  text.className = 'guideMessage';
  text.textContent = message;
  $('guidePrograms').replaceChildren(text);
  if (retry) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'retry';
    button.textContent = '重试';
    button.onclick = retry;
    text.append(' ', button);
  }
}

async function openChannelDetail(channel, preferredAt, notice = '') {
  const opener = $('channelDetail').contains(document.activeElement) ? guideView?.opener : document.activeElement;
  const fromDrawer = guideView?.fromDrawer || (inDrawer() && !APP.classList.contains('collapsed'));
  closeDetail();
  const view = { channel, days: [], day: null, openedOn: guideDayStart(guideNow()), opener, fromDrawer };
  guideView = view;
  const channelButton = $('listLive').querySelector('[data-id="' + CSS.escape(channel.channelId) + '"]');
  channelButton?.setAttribute('aria-expanded', 'true');
  $('channelDetail').classList.add('show');
  if (inDrawer()) setSide(true);
  $('channelName').textContent = channel.name;
  $('channelNumber').textContent = Number.isInteger(channel.index) ? '频道 ' + String(channel.index + 1).padStart(3, '0') : '';
  $('guideNotice').textContent = notice;
  const logo = $('channelLogo');
  logo.hidden = !channel.link;
  if (channel.link) logo.src = 'logo?link=' + encodeURIComponent(channel.link) + '&v=3';
  $('channelLive').onclick = () => playLive(channel);
  $('guideDays').replaceChildren();
  $('guideTools').hidden = true;
  $('guideAdjust').open = false;
  showChannelOffset(channelOffset(channel.channelId));
  $('guideOffsetForm').onsubmit = e => {
    e.preventDefault();
    const seconds = Math.round($('guideOffset').valueAsNumber * 60);
    if (!Number.isInteger(seconds) || Math.abs(seconds) >= GUIDE_DAY) return;
    LS.set('txtv_guide_offset_' + channel.channelId, seconds);
    channelOffsets.set(channel.channelId, seconds);
    showChannelOffset(seconds);
    $('guideAdjust').open = false;
    refreshGuideClock();
  };
  guideMessage('正在读取节目单…');
  $('channelClose').focus({ preventScroll: true });
  try {
    const days = await fetchChannelGuide(channel);
    if (guideView !== view) return;
    view.days = days.filter(d => d.start <= guideNow());
    const day = view.days.find(d => d.start === guideDayStart(preferredAt)) || view.days[0];
    if (!day) { guideMessage('此频道暂无回看日期'); return; }
    for (const d of view.days) {
      const b = document.createElement('button');
      const today = guideDayStart(guideNow());
      const label = document.createElement('strong');
      label.textContent = d.start === today ? '今天' : d.start === today - GUIDE_DAY ? '昨天' : guideWeekday.format(d.start * 1000);
      const date = document.createElement('span');
      date.textContent = d.date.slice(5).replace('-', '/');
      b.type = 'button';
      b.dataset.date = d.date;
      b.setAttribute('aria-label', d.date + ' ' + label.textContent);
      b.append(label, date);
      b.onclick = () => selectGuideDay(d);
      $('guideDays').append(b);
    }
    selectGuideDay(day, preferredAt);
  } catch (error) {
    if (guideView === view) guideMessage('节目单读取失败', () => openChannelDetail(channel, preferredAt, notice));
  }
}

function selectGuideDay(day, preferredAt) {
  const view = guideView;
  view.day = day;
  for (const b of $('guideDays').children) b.setAttribute('aria-pressed', String(b.dataset.date === day.date));
  const end = Math.min(day.start + GUIDE_DAY - 1, guideNow());
  const initial = preferredAt >= day.start && preferredAt <= end ? preferredAt :
    day.start === guideDayStart(guideNow()) ? end : day.programs[0]?.at || day.start;
  const input = $('guideTime');
  input.value = broadcastClock(initial);
  input.max = broadcastClock(end);
  input.setCustomValidity('');
  input.oninput = () => {
    input.setCustomValidity('');
    input.max = broadcastClock(Math.min(day.start + GUIDE_DAY - 1, guideNow()));
  };
  $('guideTools').hidden = false;
  $('guideJump').onsubmit = e => {
    e.preventDefault();
    const at = day.start + input.valueAsNumber / 1000;
    if (!Number.isInteger(at) || at > guideNow() || at < day.start || at >= day.start + GUIDE_DAY) {
      input.setCustomValidity('请选择本日已播出的时刻');
      input.reportValidity();
      return;
    }
    playChannelReplay(view.channel, view.days, at);
  };
  const list = $('guidePrograms');
  list.replaceChildren();
  if (!day.programs.length) guideMessage('当天没有节目名称，可按指定时间回看。');
  for (const program of day.programs) {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'guideRow';
    row.dataset.at = program.at;
    const time = document.createElement('time'), title = document.createElement('span'), state = document.createElement('small');
    time.dateTime = new Date(program.at * 1000).toISOString();
    time.textContent = broadcastClock(program.at, program.at % 60 !== 0);
    title.textContent = program.title;
    row.append(time, title, state);
    row.onclick = () => playChannelReplay(view.channel, view.days, program.at + channelOffset(view.channel.channelId));
    list.append(row);
  }
  refreshGuideClock();
  list.scrollTop = 0;
  const anchor = preferredAt ?? (day.start === guideDayStart(guideNow()) ? guideNow() : null);
  if (anchor != null) {
    const program = programAt(view.days, anchor - channelOffset(view.channel.channelId));
    const row = program && list.querySelector('[data-at="' + program.at + '"]');
    if (row) list.scrollTop = row.offsetTop - list.clientHeight / 3;
  }
}

function refreshGuideClock() {
  if (!guideView?.day) return;
  const { day, days } = guideView, now = guideNow();
  if (guideView.openedOn !== guideDayStart(now)) {
    openChannelDetail(guideView.channel, day.start === guideView.openedOn ? now : day.start);
    return;
  }
  $('guideTime').max = broadcastClock(Math.min(day.start + GUIDE_DAY - 1, now));
  const offset = channelOffset(guideView.channel.channelId);
  const current = programAt(days, now - offset);
  for (const row of $('guidePrograms').querySelectorAll('.guideRow')) {
    const at = Number(row.dataset.at), target = at + offset;
    const expired = !days.some(d => d.start === guideDayStart(target));
    row.disabled = target > now || expired;
    row.classList.toggle('airing', at === current?.at);
    row.lastChild.textContent = target > now ? '未播' : expired ? '已过期' : at === current?.at ? '正在播出' : '›';
  }
}

function reopenChannelGuide() {
  const channel = replay?.channel || channels.find(c => c.channelId === curId);
  if (channel) openChannelDetail(channel, replay ? vodBase + V.currentTime : guideNow());
}

function playChannelReplay(channel, days, at, paused = false) {
  if (!Number.isSafeInteger(at) || at > guideNow() || !days.some(d => d.start === guideDayStart(at))) return;
  closeDetail();
  curId = channel.channelId;
  curFilm = null;
  curEps = [];
  replay = { channel, days };
  mark(curId);
  startReplayAt(at, paused);
  pushRecent({ key: 'live:' + curId, type: 'live', ...channel, at });
  saveState();
}

function replayTitle(at) {
  const title = programAt(replay.days, at - channelOffset(replay.channel.channelId))?.title;
  return replay.channel.name + ' · ' + broadcastStamp(at).slice(5, 10) + ' 回看' + (title ? ' · ' + title : '');
}

function startReplayAt(at, paused) {
  vodBase = Math.floor(at);
  vodDur = 0;
  const url = 'replay/' + encodeURIComponent(replay.channel.channelId) + '?at=' + vodBase;
  startPlay(replayTitle(vodBase), url, false, paused);
}

function replayBounds() {
  const start = guideDayStart(vodBase + V.currentTime);
  return { start, end: Math.min(start + GUIDE_DAY - 1, guideNow()) };
}
