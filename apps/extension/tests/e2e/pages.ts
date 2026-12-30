export const SIMPLE_PAGE = '<!doctype html><title>Test site</title><h1>Test site</h1>';

/** Exercises what the page reader has to handle. "HIDDEN" marks text that must not be read. */
export const SHOP_PAGE = `<!doctype html>
<html lang="en">
  <title>Lamp shop</title>
  <style>
    .banner { position: fixed; right: 0; bottom: 0; width: 300px; height: 80px; background: white; }
    .under { position: fixed; right: 20px; bottom: 20px; }
  </style>
  <h1>Desk <em>lamps</em><span style="opacity: 0">HIDDEN in heading</span></h1>
  <p>Read our <a href="/returns">returns policy</a> first.</p>
  <form>
    <label>Email <input type="email" /></label>
    <label>Password <input type="password" /></label>
    <label>Card number <input name="card" /></label>
    <label>Notes <textarea></textarea></label>
    <label><input type="checkbox" checked style="opacity: 0" /> Gift wrap</label>
    <label>Colour <select><option>Blue</option><option selected>Red</option></select></label>
    <input type="hidden" name="csrf" value="csrf-value" />
    <button disabled>Sold out<i style="visibility: hidden">HIDDEN in button</i></button>
  </form>
  <details><summary>Details</summary><p>HIDDEN until opened</p></details>
  <div style="cursor: pointer">Open card</div>
  <div id="host"></div>
  <p style="display: none">HIDDEN display</p>
  <p style="visibility: hidden">HIDDEN visibility</p>
  <p style="opacity: 0">HIDDEN opacity</p>
  <script>
    document.querySelector('#host').attachShadow({ mode: 'open' }).innerHTML =
      '<button>Shadow button</button>';
  </script>
  <button class="under">Under the banner</button>
  <div class="banner">Cookies</div>
  <button style="margin-top: 3000px">Far below</button>
</html>`;

/** Embeds the marks page from another site, the way shops embed card forms. */
export const framePage = (marksUrl: string) => `<!doctype html>
<title>Checkout</title>
<style>body { margin: 0 } iframe { position: absolute; left: 50px; top: 60px; border: 0 }</style>
<iframe src="${marksUrl}" width="700" height="500"></iframe>`;

/** Marks at known positions, for comparing a screenshot with the page. */
export const MARKS_PAGE = `<!doctype html>
<title>Marks</title>
<style>
  body { margin: 0; background: white; height: 3000px; }
  div { position: absolute; width: 20px; height: 20px; background: rgb(255, 0, 0); }
  input { position: absolute; left: 100px; top: 200px; width: 200px; height: 30px; }
</style>
<div style="left: 40px; top: 30px"></div>
<div style="left: 600px; top: 400px"></div>
<input name="card-number" aria-label="Card number" />`;

/** Notes in "window.log" what really happened, and whether it looked like a real user. */
export const ACTION_PAGE = `<!doctype html>
<title>Order</title>
<style>
  .covered { position: absolute; left: 500px; top: 20px; width: 120px; height: 30px; }
  .cover { position: absolute; left: 480px; top: 0; width: 200px; height: 80px; background: white; }
</style>
<button type="button" id="next">Next</button>
<button type="button" id="buy">Buy now</button>
<button type="button" id="alert">Greet</button>
<button type="button" id="popup">Preview</button>
<button type="button" id="trap">Continue</button>
<button type="button" disabled>Later</button>
<button type="button" class="covered">Behind</button>
<div class="cover">Cookies</div>
<div id="host"></div>
<a href="/second">Second page</a>
<form id="search"><input type="search" aria-label="Search" /></form>
<form id="contact">
  <label>Name <input name="name" value="old" /></label>
  <label>Password <input type="password" name="password" /></label>
  <label><input type="checkbox" name="gift" /> Gift wrap</label>
  <label>Colour <select name="colour"><option value="b">Blue</option><option value="r">Red</option></select></label>
  <button>Send message</button>
</form>
<div id="icon" style="cursor: pointer; width: 20px; height: 20px"></div>
<label><input type="checkbox" id="terms" /> I agree to the terms</label>
<div tabindex="0" aria-label="Next">
  <iframe title="Card form" srcdoc="<button>Pay</button>" width="200" height="60"></iframe>
</div>
<div style="height: 3000px"></div>
<button type="button" id="far">Far below</button>
<script>
  window.log = [];
  const note = (text) => window.log.push(text);
  document.querySelector('#host').attachShadow({ mode: 'closed' }).innerHTML =
    '<button type="button">Shadow</button>';
  for (const type of ['click', 'dblclick', 'input', 'change', 'submit']) {
    document.addEventListener(type, (event) => {
      const { id, name, tagName, form } = event.target;
      note([type, id || name || (form && form.id) || tagName.toLowerCase(), event.isTrusted].join(' '));
      if (type === 'submit') event.preventDefault();
    }, true);
  }
  document.querySelector('#trap').onmousemove = (event) => { event.target.textContent = 'Buy now'; };
  document.querySelector('#alert').onclick = () => alert('Hello');
  document.querySelector('#popup').onclick = () => window.open('/popup');
</script>`;

/** Reacts late, like a shop that asks its server first. */
export const TASK_PAGE = `<!doctype html>
<title>Lamps</title>
<button type="button" id="add">Add lamp</button>
<a href="/basket">Go to basket</a>
<p id="count"></p>
<script>
  document.querySelector('#add').onclick = () =>
    setTimeout(() => { document.querySelector('#count').textContent = '1 lamp in the basket'; }, 700);
</script>`;

export const BASKET_PAGE = `<!doctype html><title>Basket</title><p>Your basket: 1 lamp</p>`;
