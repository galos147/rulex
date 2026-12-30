export const SIMPLE_PAGE = '<!doctype html><title>Test site</title><h1>Test site</h1>';

/** Exercises what the page reader has to handle. "HIDDEN" marks text that must not be read. */
export const SHOP_PAGE = `<!doctype html>
<html lang="en">
  <title>Lamp shop</title>
  <style>
    .banner { position: fixed; right: 0; bottom: 0; width: 300px; height: 80px; background: white; }
    .under { position: fixed; right: 20px; bottom: 20px; }
  </style>
  <h1>Desk <em>lamps</em></h1>
  <p>Read our <a href="/returns">returns policy</a> first.</p>
  <form>
    <label>Email <input type="email" /></label>
    <label>Password <input type="password" /></label>
    <label>Card number <input name="card" /></label>
    <label>Notes <textarea></textarea></label>
    <label><input type="checkbox" checked style="opacity: 0" /> Gift wrap</label>
    <label>Colour <select><option>Blue</option><option selected>Red</option></select></label>
    <input type="hidden" name="csrf" value="csrf-value" />
    <button disabled>Sold out</button>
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
