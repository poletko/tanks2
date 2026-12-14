// Loading data files with retries. A browser sometimes cancels a request while the page is still starting
// (seen in headless Chrome: the first image load aborted after ~20 ms, the next one fine), so every data file
// gets up to TRIES attempts before the game gives up.
const TRIES = 3;
const wait = ms => new Promise(r => setTimeout(r, ms));

// fetch that retries network errors (not HTTP errors such as 404, which are answers)
export async function fetchRetry(url, opts) {
  for (let i = 1; ; i++) {
    try {
      return await fetch(url, opts);
    } catch (e) {
      if (i >= TRIES) throw e;
      await wait(200 * i);
    }
  }
}

export async function loadImage(url) {
  for (let i = 1; ; i++) {
    try {
      return await new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error('ni mogoče naložiti ' + url));
        img.src = url;
      });
    } catch (e) {
      if (i >= TRIES) throw e;
      await wait(200 * i);
    }
  }
}
