const { XMLParser, XMLValidator } = require('fast-xml-parser');

const parser = new XMLParser({ ignoreAttributes: false, parseTagValue: false });
const list = value => value == null ? [] : Array.isArray(value) ? value : [value];
const DAY = 86400;

function parseChannelGuide(raw) {
  if (raw == null) return [];
  if (typeof raw !== 'string' || XMLValidator.validate(raw) !== true)
    throw new Error('频道节目单暂时不可用');
  const table = parser.parse(raw).timeTable;
  if (table == null) throw new Error('节目单格式无法识别');
  const days = new Map();
  for (const item of list(table.item)) {
    const date = item['@_name'];
    if (!/^\d{4}-\d\d-\d\d$/.test(date)) continue;
    // 原生节目表统一以 UTC+8 编排。传给播放器的是 Unix 秒，与浏览器或服务器所在时区无关。
    const start = Date.parse(date + 'T00:00:00+08:00') / 1000;
    if (!Number.isInteger(start) || new Date((start + 28800) * 1000).toISOString().slice(0, 10) !== date) continue;
    if (!days.has(date)) days.set(date, { date, start, programs: [] });
    const day = days.get(date);
    for (const p of list(item.prgItem)) {
      const match = /^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/.exec(p.time);
      if (!match || typeof p.name !== 'string' || !p.name.trim()) continue;
      const at = start + Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3] || 0);
      day.programs.push({ at, title: p.name.trim() });
    }
  }
  for (const day of days.values()) day.programs.sort((a, b) => a.at - b.at);
  return [...days.values()].sort((a, b) => b.start - a.start);
}

function replayChannel(catalog, id) {
  const live = catalog.live.find(channel => channel.channelId === id);
  if (!live) return null;
  const back = catalog.backplay || [];
  return back.find(channel => channel.channelId === id) ||
    (live.link && back.find(channel => channel.link === live.link)) || null;
}

function inReplayWindow(days, at, now) {
  return Number.isSafeInteger(at) && at > 0 && at <= now && at < 2147483647 &&
    days.some(day => day.start <= at && at < day.start + DAY);
}

// 原生先落在 20 秒录像片段的开头。只请求对齐的起点，再在解码后的时间轴上补足余数。
function replayStart(at) {
  const skip = at % 20;
  return { anchor: at - skip, skip };
}

function firstReplayClip(log, sinceMs) {
  for (const line of log.split('\n')) {
    const m = /^\s*(\d+\.\d+)\s+.*?antV3A\s*:\s*Sent loading clip ts: \{(\d+)\}/.exec(line);
    if (m && Number(m[1]) >= sinceMs / 1000) return Number(m[2]);
  }
  return null;
}

module.exports = { parseChannelGuide, replayChannel, inReplayWindow, replayStart, firstReplayClip };
