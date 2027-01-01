// The sites of a library that does not exist, for the drives that need
// something to look at. One is as white as a page and one as black: a
// picture of either is to keep an edge.
const page = (style: string, body: string) =>
  `<!doctype html><meta charset="utf-8"><style>*{box-sizing:border-box}body{margin:0;height:100vh;overflow:hidden;font-family:system-ui}h1{margin:0}${style}</style>${body}`;

export const SITES = {
  welcome: page(
    "body{background:#f6efe4;color:#20322b}h1{padding:120px 60px 24px;max-width:900px;font:600 104px/1 Georgia,serif}p{padding:0 60px;font-size:25px}i{position:absolute;bottom:0;width:62px;border-radius:6px 6px 0 0}",
    `<h1>Open a book, stay a while.</h1><p>The library of the neighbourhood, Tuesday to Sunday.</p>${[
      [380, "#d9573b"],
      [300, "#20322b"],
      [430, "#e7a93c"],
      [340, "#5f8f7b"],
      [400, "#8d3f5c"],
    ]
      .map(
        ([height, color], index) =>
          `<i style="height:${height}px;background:${color};right:${70 + index * 72}px"></i>`,
      )
      .join("")}`,
  ),
  card: page(
    "body{display:grid;grid-template-columns:1fr 1fr;color:#12213f}div{padding:90px 70px;font-size:24px}div:first-child{background:#1f4bd8;color:#fff}h1{font-size:68px;line-height:1.05}u{display:block;height:64px;margin:10px 0 30px;border:2px solid #b9c3dd;border-radius:12px}",
    "<div><h1>Your card in three steps</h1><p>Free under 26.</p></div><div>First name<u></u>Last name<u></u>Date of birth<u></u></div>",
  ),
  children: page(
    "body{padding-top:80px;background:#ffd9e6;color:#3a1140;text-align:center}h1{font-size:96px;line-height:1}p{font-size:28px}i{position:absolute;bottom:-170px;width:420px;height:420px;border-radius:50%}",
    '<h1>The corner<br>of the curious</h1><p>Tales, games and workshops from 3 years old</p><i style="left:-60px;background:#7b3ff2"></i><i style="left:430px;background:#ff7a3d"></i><i style="right:-80px;background:#17b6a7"></i>',
  ),
  white: page("h1{padding:60px;font-size:40px;color:#ccc}", "<h1>Draft</h1>"),
  black: page(
    "body{background:#000}h1{padding:60px;font-size:40px;color:#333}",
    "<h1>Night</h1>",
  ),
} as const;
