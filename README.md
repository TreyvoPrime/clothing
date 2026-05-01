# Clothing Saver

A local wardrobe studio for saving clothing from product links, organizing pieces by category, and previewing outfit combinations.

## Run it

```bash
npm install
npm run dev
```

The web app runs on `http://localhost:5173`. The preview API runs on `http://localhost:4175` and is proxied by Vite during development.

## Deploy on Railway

Connect this GitHub repository to Railway and deploy it as a Node app. Railway will install dependencies, then use `railway.json` to run:

```bash
npm run build
npm run start
```

No custom environment variables are required. Railway provides `PORT`, and the Express server serves both the built React app and `/api/preview` from the same service.

## What it does

- Saves clothing items locally in the browser.
- Extracts product images from links when the store exposes `og:image`, Twitter card images, or Product JSON-LD.
- Uses deeper image fallbacks for modern store pages, including lazy image attributes and embedded image URLs.
- Organizes pieces by category.
- Lets you build, shuffle, clear, and save outfit combinations.
- Keeps an optional direct image URL field for stores such as SHEIN when their risk screen blocks automated previews.
