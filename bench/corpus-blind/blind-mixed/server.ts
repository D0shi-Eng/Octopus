import express from 'express';
import { editorPage } from './render';

const app = express();
app.use(express.json());
app.get('/', (_req, res) => res.type('html').send(editorPage()));
app.post('/calculate', async (req, res) => {
  try {
    const result = await fetch('http://127.0.0.1:4105/calculate', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ expression: req.body.expression })
    });
    res.status(result.status).type('json').send(await result.text());
  } catch {
    res.status(502).json({ error: 'Utility service unavailable' });
  }
});
app.listen(4104, '127.0.0.1');
