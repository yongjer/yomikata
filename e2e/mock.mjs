// Stands in for the Gemini API and serves the test page.
import http from 'node:http';

const PAGE = `<!doctype html><html lang="en"><meta charset="utf-8"><title>t</title>
<p id="en">The cat sat down. I <b>read</b> that book last year. Goodbye.</p>
<p id="ja" lang="ja">まず<ruby>箸<rt>はし</rt></ruby>を使う。今日の日本社会は多くの課題を
抱えている。終わり。</p>
<p id="zh" lang="zh-TW">股票市場</p>
<p id="hid">They <span style="display:none">secret</span>often <span>lead</span> the way.</p>
<textarea id="ta">Some typed words here.</textarea>
<iframe id="f" srcdoc="<p id=in>An inner frame.</p>"></iframe></html>`;

export async function startMock(port = 8977) {
  const state = { calls: [], tts: 'ok', minuteHits: 0 };
  const server = http.createServer(async (req, res) => {
    if (req.method === 'GET') return res.writeHead(200, { 'content-type': 'text/html' }).end(PAGE);
    let raw = '';
    for await (const c of req) raw += c;
    const body = JSON.parse(raw);
    const text = body.input[0].text ?? body.input[0].content[0].text;
    state.calls.push({ model: body.model, text, key: req.headers['x-goog-api-key'] });
    const limited = (seconds, what) => {
      res.writeHead(429, { 'retry-after': seconds, 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: { message: `Rate limit exceeded (limit: ${what})`, code: 'too_many_requests' } }));
    };
    const usage = (output) => ({ total_input_tokens: 10, total_output_tokens: output, total_thought_tokens: 0 });
    if (!body.model.includes('tts')) {
      let out;
      if (body.response_format.schema.properties.ipa) out = { ipa: 'ɹɛd' };
      else if (body.response_format.schema.properties.segments) {
        const s = '今日の日本社会は多くの課題を抱えている。';
        out = { segments: [{ t: '今日', r: 'こんにち', risky: true }, { t: s.slice(2), r: 'x', risky: false }] };
      } else out = { reading: 'こんにち' };
      return res.end(JSON.stringify({ steps: [{ type: 'model_output', content: [{ type: 'text', text: JSON.stringify(out) }] }], usage: usage(20) }));
    }
    if (body.model === 'gemini-3.8-flash-tts') {
      if (state.tts === 'daily') return limited(13347, '100 requests per day');
      if (state.tts === 'minute' && !state.minuteHits++) return limited(2, '10 requests per minute');
    }
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    const send = (o) => res.write(`event: x\ndata: ${JSON.stringify(o)}\n\n`);
    const pcm = Buffer.alloc(24000);
    for (let i = 0; i < 12000; i++) pcm.writeInt16LE(Math.round(3000 * Math.sin(i / 10)), i * 2);
    // Odd-sized chunks: a sample may be split across events.
    for (let i = 0; i < pcm.length; i += 4801) {
      send({ event_type: 'step.delta', delta: { type: 'audio', data: pcm.subarray(i, i + 4801).toString('base64') } });
      await new Promise((r) => setTimeout(r, 20));
    }
    send({ event_type: 'interaction.completed', interaction: { status: 'completed', usage: usage(13) } });
    res.end('event: done\ndata: [DONE]\n\n');
  });
  await new Promise((r) => server.listen(port, '127.0.0.1', r));
  return { state, url: `http://127.0.0.1:${port}/`, close: () => server.close() };
}
