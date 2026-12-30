const test = require('node:test');
const assert = require('node:assert/strict');
const { parseChannelGuide, replayChannel, inReplayWindow, replayStart, firstReplayClip } = require('../channel-guide');

const midnight = Date.parse('2026-12-07T16:00:00Z') / 1000;

test('native guide retains advertised dates, an empty day and exact UTC+8 starts', () => {
  const days = parseChannelGuide(`<timeTable>
    <item name="2026-12-05"/>
    <item name="2026-12-08"><prgItem><time>23:59:42</time><name>001</name></prgItem>
      <prgItem><time>00:00</time><name><![CDATA[午夜 & 新闻]]></name></prgItem>
      <prgItem><time>24:00</time><name>无效时间</name></prgItem></item>
    <item name="2026-02-30"/>
  </timeTable>`);
  assert.deepEqual(days.map(d => d.date), ['2026-12-08', '2026-12-05']);
  assert.deepEqual(days[0].programs, [
    { at: midnight, title: '午夜 & 新闻' },
    { at: midnight + 86382, title: '001' },
  ]);
  assert.deepEqual(days[1].programs, []);
});

test('an unavailable guide can be distinguished from a channel with no listings', () => {
  assert.deepEqual(parseChannelGuide(null), []);
  assert.deepEqual(parseChannelGuide('<timeTable/>'), []);
  for (const bad of ['-2', '<error/>', '<timeTable><item>']) assert.throws(() => parseChannelGuide(bad));
});

test('replay uses the native backplay ID, independent of list order', () => {
  const live = [{ channelId: 'a', link: 'one' }, { channelId: 'b', link: 'two' }, { channelId: 'c' }];
  const backplay = [{ channelId: 'bb', link: 'two' }, { channelId: 'a', link: 'one' }];
  assert.equal(replayChannel({ live, backplay }, 'a'), backplay[1]);
  assert.equal(replayChannel({ live, backplay }, 'b'), backplay[0]);
  assert.equal(replayChannel({ live, backplay }, 'c'), null);
});

test('arbitrary seconds are playable only within a returned day and up to now', () => {
  const days = [{ start: midnight }, { start: midnight - 2 * 86400 }];
  const now = midnight + 3600;
  for (const at of [midnight, now, midnight - 86401]) assert.ok(inReplayWindow(days, at, now));
  for (const at of [now + 1, midnight - 1, midnight - 86400, midnight + 0.1, NaN, 0])
    assert.equal(inReplayWindow(days, at, now), false);
});

test('native clip alignment plus output trim preserves every requested second', () => {
  for (const offset of [0, 1, 19, 20, 37, 40, 59, 60, 86399]) {
    const { anchor, skip } = replayStart(midnight + offset);
    assert.equal(anchor % 20, 0);
    assert.ok(skip >= 0 && skip < 20);
    assert.equal(anchor + skip, midnight + offset);
  }
});

test('only the first archive clip reported after this play call counts', () => {
  const log = [
    ' 1796659200.125 123 500 E antV3A  : Sent loading clip ts: {1796650000}, buffsize: 0',
    ' 1796659204.324 123 534 E antV3A  : Sent loading clip ts: {1796659010}, buffsize: 75',
    ' 1796659206.300 123 534 E antV3A  : Sent loading clip ts: {1796659030}, buffsize: 0',
  ].join('\n');
  assert.equal(firstReplayClip(log, 1796659201200), 1796659010);
  assert.equal(firstReplayClip(log, 1796659209000), null);
  assert.equal(firstReplayClip('', 1796659201200), null);
});
