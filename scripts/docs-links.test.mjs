import assert from 'node:assert/strict';
import test from 'node:test';

test('Docs and all FAQ answers use the same branded origin locally and on a hosted build', async (t)=>{
  const key = 'NEXT_PUBLIC_OUTSYD_DOCS_URL';
  const previous = process.env[key];
  t.after(()=>{
    if (previous===undefined) delete process.env[key];
    else process.env[key] = previous;
  });

  delete process.env[key];
  const {docsUrl,helpTopics} = await import('../lib/help.ts?defaults');
  for (const host of ['localhost','127.0.0.1','[::1]']) {
    assert.equal(docsUrl('/',host),'http://localhost:3002/');
    for (const topic of helpTopics) {
      assert.match(topic.path,/^\/[a-z-]+#section-[a-f0-9]+$/);
      assert.equal(docsUrl(topic.path,host),'http://localhost:3002'+topic.path);
    }
  }
  assert.equal(docsUrl(),'https://docs.outsyd.fun/');
  assert.equal(docsUrl(helpTopics[0].path),'https://docs.outsyd.fun'+helpTopics[0].path);

  process.env[key] = 'https://outsyd-docs-preview.netlify.app';
  const preview = await import('../lib/help.ts?preview');
  assert.equal(preview.docsUrl(),'https://outsyd-docs-preview.netlify.app/');
  assert.equal(preview.docsUrl(helpTopics[0].path,'localhost'),'https://outsyd-docs-preview.netlify.app'+helpTopics[0].path);
});
