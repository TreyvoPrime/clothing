import express from 'express';
import * as cheerio from 'cheerio';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';

const app = express();
const port = Number(process.env.API_PORT || process.env.PORT || 4175);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const distPath = path.resolve(__dirname, '..', 'dist');
const isProduction = process.env.NODE_ENV === 'production';

app.disable('x-powered-by');
app.use(express.json({ limit: '32kb' }));

app.get('/api/health', (_request, response) => {
  response.json({ ok: true });
});

app.get('/api/preview', async (request, response) => {
  const rawUrl = String(request.query.url || '').trim();

  if (!rawUrl) {
    response.status(400).json({ error: 'Missing url' });
    return;
  }

  let target;

  try {
    target = new URL(rawUrl.match(/^https?:\/\//i) ? rawUrl : `https://${rawUrl}`);
  } catch {
    response.status(400).json({ error: 'Invalid url' });
    return;
  }

  if (!['http:', 'https:'].includes(target.protocol)) {
    response.status(400).json({ error: 'Only http and https links are supported' });
    return;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);

  try {
    const upstream = await fetch(target.href, {
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        accept:
          'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/png,image/jpeg,*/*;q=0.8',
        'accept-language': 'en-US,en;q=0.9',
        'user-agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36 ClothingSaver/1.0',
      },
    });

    if (!upstream.ok) {
      response.status(502).json({ error: `Store returned ${upstream.status}` });
      return;
    }

    const contentType = upstream.headers.get('content-type') || '';

    if (contentType.startsWith('image/')) {
      response.json({
        title: prettifyHost(target.hostname),
        image: upstream.url,
        source: target.hostname,
        siteName: prettifyHost(target.hostname),
        url: target.href,
      });
      return;
    }

    const html = await upstream.text();
    const $ = cheerio.load(html);
    const blocked = isChallengePage(upstream.url, html);

    let title =
      productTitleFromJsonLd($) ||
      metaContent($, [
        'meta[property="og:title"]',
        'meta[name="twitter:title"]',
        'meta[name="title"]',
      ]) ||
      cleanText($('h1').first().text()) ||
      cleanText($('title').first().text()) ||
      prettifyHost(target.hostname);

    let siteName =
      metaContent($, ['meta[property="og:site_name"]', 'meta[name="application-name"]']) ||
      prettifyHost(target.hostname);

    const imageCandidates = [
      metaContent($, [
        'meta[property="og:image:secure_url"]',
        'meta[property="og:image"]',
        'meta[name="twitter:image"]',
        'meta[name="twitter:image:src"]',
        'meta[itemprop="image"]',
      ]),
      ...productImagesFromJsonLd($),
      ...imagesFromHtml($),
      ...imagesFromText(html),
    ];

    let image = bestImageCandidate(imageCandidates, upstream.url || target.href, target.hostname);

    if (blocked && isSheinHost(target.hostname)) {
      siteName = 'SHEIN';
      title = sheinFallbackTitle(target.href);
      if (image && !isSheinProductImage(image)) {
        image = null;
      }
    }

    response.json({
      title,
      image,
      source: target.hostname,
      siteName,
      url: target.href,
      blocked,
      message: blocked
        ? 'The store returned a risk challenge instead of product metadata.'
        : image
          ? 'Preview image found.'
          : 'No product image was exposed by the page.',
    });
  } catch (error) {
    const message = error?.name === 'AbortError' ? 'Preview request timed out' : 'Preview failed';
    response.status(502).json({ error: message });
  } finally {
    clearTimeout(timeout);
  }
});

if (fs.existsSync(distPath)) {
  app.use(
    express.static(distPath, {
      etag: true,
      maxAge: isProduction ? '1h' : 0,
      setHeaders(response, filePath) {
        if (filePath.includes(`${path.sep}assets${path.sep}`)) {
          response.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        }
      },
    }),
  );
  app.get(/.*/, (_request, response) => {
    response.sendFile(path.join(distPath, 'index.html'));
  });
} else if (isProduction) {
  app.get(/.*/, (_request, response) => {
    response.status(503).send('Clothing Saver has not been built yet. Run npm run build before starting.');
  });
}

app.listen(port, () => {
  console.log(`Clothing Saver running on port ${port}`);
});

function metaContent($, selectors) {
  for (const selector of selectors) {
    const value = cleanText($(selector).first().attr('content'));
    if (value) {
      return value;
    }
  }

  return null;
}

function productImagesFromJsonLd($) {
  const candidates = [];

  $('script[type="application/ld+json"]').each((_index, element) => {
    const raw = $(element).contents().text();
    if (!raw) {
      return;
    }

    try {
      const parsed = JSON.parse(raw);
      collectImages(parsed, candidates);
    } catch {
      const blocks = raw
        .split('\n')
        .map((part) => part.trim())
        .filter(Boolean);

      for (const block of blocks) {
        try {
          collectImages(JSON.parse(block), candidates);
        } catch {
          // Some shops inject invalid tracking snippets inside JSON-LD blocks.
        }
      }
    }
  });

  return candidates;
}

function collectImages(node, candidates) {
  if (!node) {
    return;
  }

  if (Array.isArray(node)) {
    node.forEach((child) => collectImages(child, candidates));
    return;
  }

  if (typeof node !== 'object') {
    return;
  }

  const type = Array.isArray(node['@type']) ? node['@type'].join(' ') : node['@type'];
  const isProduct = typeof type === 'string' && type.toLowerCase().includes('product');

  if (isProduct && node.image) {
    const image = Array.isArray(node.image) ? node.image[0] : node.image;
    if (typeof image === 'string') {
      candidates.push(image);
    } else if (image?.url) {
      candidates.push(image.url);
    }
  }

  for (const key of ['image', 'imageUrl', 'image_url', 'goods_img', 'original_img', 'thumbnailUrl']) {
    const value = node[key];
    if (typeof value === 'string') {
      candidates.push(value);
    } else if (Array.isArray(value)) {
      value.forEach((item) => {
        if (typeof item === 'string') {
          candidates.push(item);
        } else if (item?.url) {
          candidates.push(item.url);
        }
      });
    }
  }

  collectImages(node['@graph'], candidates);
}

function productTitleFromJsonLd($) {
  const names = [];

  $('script[type="application/ld+json"]').each((_index, element) => {
    const raw = $(element).contents().text();
    if (!raw) {
      return;
    }

    try {
      collectProductNames(JSON.parse(raw), names);
    } catch {
      // Invalid JSON-LD blocks are common on storefronts.
    }
  });

  return cleanText(names.find(Boolean));
}

function collectProductNames(node, candidates) {
  if (!node) {
    return;
  }

  if (Array.isArray(node)) {
    node.forEach((child) => collectProductNames(child, candidates));
    return;
  }

  if (typeof node !== 'object') {
    return;
  }

  const type = Array.isArray(node['@type']) ? node['@type'].join(' ') : node['@type'];
  const isProduct = typeof type === 'string' && type.toLowerCase().includes('product');

  if (isProduct && typeof node.name === 'string') {
    candidates.push(node.name);
  }

  collectProductNames(node['@graph'], candidates);
}

function imagesFromHtml($) {
  const candidates = [];
  const attributes = [
    'src',
    'data-src',
    'data-original',
    'data-lazy',
    'data-image',
    'data-img',
    'data-zoom-image',
    'content',
  ];

  $('img, source, link[rel~="image_src"], meta').each((_index, element) => {
    for (const attribute of attributes) {
      const value = $(element).attr(attribute);
      if (value) {
        candidates.push(...splitImageAttribute(value));
      }
    }

    const srcset = $(element).attr('srcset') || $(element).attr('data-srcset');
    if (srcset) {
      candidates.push(...splitSrcSet(srcset));
    }
  });

  return candidates;
}

function imagesFromText(text) {
  const normalized = decodeLoose(text);
  const matches = normalized.match(/(?:https?:)?\/\/[^"'()<>\s\\]+\.(?:jpe?g|png|webp|avif)(?:\?[^"'()<>\s\\]*)?/gi);
  return matches || [];
}

function splitImageAttribute(value) {
  const trimmed = decodeLoose(value).trim();
  if (!trimmed) {
    return [];
  }

  if (trimmed.includes(',')) {
    return splitSrcSet(trimmed);
  }

  return [trimmed];
}

function splitSrcSet(value) {
  return decodeLoose(value)
    .split(',')
    .map((part) => part.trim().split(/\s+/)[0])
    .filter(Boolean);
}

function bestImageCandidate(candidates, base, hostname) {
  const normalized = [...new Set(candidates.map((value) => resolveMaybeUrl(value, base)).filter(Boolean))];

  return (
    normalized
      .map((url) => ({ url, score: imageScore(url, hostname) }))
      .filter((candidate) => candidate.score > 0)
      .sort((a, b) => b.score - a.score)[0]?.url || null
  );
}

function imageScore(url, hostname) {
  const lower = url.toLowerCase();
  const isShein = isSheinHost(new URL(url).hostname);
  let score = 10;

  if (!/\.(jpe?g|png|webp|avif)(\?|$)/i.test(url)) {
    return 0;
  }

  if (/logo|sprite|icon|avatar|payment|paypal|visa|mastercard|klarna|afterpay|loader|empty|cart|banner|captcha|privacy|app[_-]?store|google[_-]?play/.test(lower)) {
    score -= 35;
  }

  if (/product|goods|detail|original|main|zoom|large|images3_pi|images3_spmp|images3_smp/.test(lower)) {
    score += 30;
  }

  if (lower.includes(new URL(`https://${hostname}`).hostname.replace(/^www\./, ''))) {
    score += 12;
  }

  if (isShein) {
    score += 10;
    if (isSheinProductImage(url)) {
      score += 45;
    }
    if (/images3_ccc|images3_acp|images3_ach|she_dist|robot|prime|shipping|search|empty-cart|ccc\//.test(lower)) {
      score -= 55;
    }
  }

  if (/\.(svg|gif)(\?|$)/i.test(url)) {
    score -= 20;
  }

  return score;
}

function isChallengePage(url, html) {
  return /\/risk\/(?:challenge|action\/limit)/i.test(url) || /captcha_type|risk-id|DDoS attack suspected/i.test(html);
}

function isSheinHost(hostname) {
  return /(^|\.)shein\.com$|(^|\.)ltwebstatic\.com$/.test(hostname.toLowerCase());
}

function isSheinProductImage(url) {
  return /images3_pi|images3_spmp|images3_smp|_pi\/|_spmp\/|_smp\//i.test(url);
}

function sheinFallbackTitle(url) {
  const productId = url.match(/-p-(\d+)\.html/i)?.[1] || url.match(/goods-p-(\d+)\.html/i)?.[1];
  return productId ? `SHEIN item ${productId}` : 'SHEIN item';
}

function resolveMaybeUrl(value, base) {
  if (!value) {
    return null;
  }

  try {
    return new URL(value, base).href;
  } catch {
    return null;
  }
}

function cleanText(value) {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
}

function prettifyHost(hostname) {
  return hostname.replace(/^www\./, '').split('.')[0].replace(/[-_]/g, ' ');
}

function decodeLoose(value) {
  return String(value)
    .replace(/\\u002F/g, '/')
    .replace(/\\\//g, '/')
    .replace(/&amp;/g, '&')
    .replace(/^\/\//, 'https://');
}
