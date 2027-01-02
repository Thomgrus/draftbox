import type { Child } from "hono/jsx";

// The shapes that are drawn more than once, each from where it grows, up.
function Shapes() {
  return (
    <svg width="0" height="0" aria-hidden="true">
      <defs>
        {/* The whole sheet, 400 wide and 300 high: a face is a square of
            100, and shows its own part. */}
        <g id="sheet">
          <g class="guide">
            <path d="M0 106H400M0 124H400M0 155H400M0 186H400" />
            <path d="M14 100V200M95 100V200M150 100V200M232 100V200" />
            <circle cx="54" cy="155" r="44" />
            <circle cx="191" cy="155" r="44" />
          </g>
          {/* d, r, a, f, t. Each is as long as 1, whatever its shape, for
              all to be drawn in the same time. */}
          <g class="letter">
            <ellipse pathLength="1" cx="54" cy="155" rx="36" ry="31" />
            <path pathLength="1" d="M90 100V192.5" />
            <path
              pathLength="1"
              d="M116 192.5V117.5M116 158C116 136 128 124 148 124"
            />
            <ellipse pathLength="1" cx="195" cy="155" rx="36" ry="31" />
            <path pathLength="1" d="M231 117.5V192.5" />
            <path
              pathLength="1"
              d="M268 192.5V134C268 116 278 106.5 298 106.5M248 130H300"
            />
            <path
              pathLength="1"
              d="M328 103V160C328 178 338 186 356 186H366M308 130H366"
            />
          </g>
          {/* What is sketched on the two flaps: the head of a page, and its
              text. */}
          <g class="sketch">
            <rect x="212" y="14" width="14" height="14" rx="3" />
            <path d="M252 21H262M268 21H278M284 21H290M212 40H288" />
            <rect x="212" y="52" width="76" height="34" />
            <path d="M212 52L288 86M288 52L212 86" />
            <path d="M212 222H288M212 231H280M212 240H286M212 249H250" />
            <rect x="212" y="262" width="32" height="14" rx="3" />
            <path d="M220 269H236" />
          </g>
        </g>

        <path id="leaf" d="M0 0C-13-25-10-70 0-100 10-70 13-25 0 0Z" />
        {/* A long one that bends to the left, and its side in the shade. */}
        <path id="blade" d="M0 0C-14-24-22-67-25-97-3-71 11-26 0 0Z" />
        <path id="blade-shade" d="M0 0C-3-33-11-65-25-97-3-71 11-26 0 0Z" />

        {/* A fern: pairs of leaves up a stem, each pair turned a little from
            the one under it, and a little smaller. */}
        <g id="pair">
          <path d="M-1 0H1L1-10.4H-1Z" />
          <use href="#leaf" transform="rotate(-56) scale(.42 .3)" />
          <use href="#leaf" transform="rotate(56) scale(.42 .3)" />
        </g>
        <g id="pairs">
          <use href="#pair" />
          <use
            href="#pair"
            transform="translate(0 -10.4) rotate(-2.6) scale(.94)"
          />
          <use
            href="#pair"
            transform="translate(-.4 -20.2) rotate(-5.2) scale(.88)"
          />
          <use
            href="#pair"
            transform="translate(-1.3 -29.3) rotate(-7.8) scale(.83)"
          />
        </g>
        <g id="fern">
          <use href="#pairs" />
          <use
            href="#pairs"
            transform="translate(-2.4 -37.9) rotate(-10.4) scale(.78)"
          />
          <use
            href="#pairs"
            transform="translate(-9.7 -66.6) rotate(-20.8) scale(.61)"
          />
          <use
            href="#pairs"
            transform="translate(-19.3 -87.7) rotate(-31.2) scale(.48)"
          />
          <use
            href="#leaf"
            transform="translate(-29.6 -102.5) rotate(-41.6) scale(.14)"
          />
        </g>

        <path id="petal" d="M0 0C-25-25-19-70 0-100 19-70 25-25 0 0Z" />
        <g id="petals">
          <use href="#petal" />
          <use href="#petal" transform="rotate(90)" />
          <use href="#petal" transform="rotate(180)" />
          <use href="#petal" transform="rotate(270)" />
        </g>
        <g id="daisy">
          <use href="#petals" />
          <use href="#petals" transform="rotate(45)" />
        </g>
        <g id="aster">
          <use href="#petals" />
          <use href="#petals" transform="rotate(30)" />
          <use href="#petals" transform="rotate(60)" />
        </g>
      </defs>
    </svg>
  );
}

// A face of the box: its side of the sheet, whose part starts at from, what
// is printed on the other side if that is ever seen, and the face that hangs
// on it, if any.
function Face(props: {
  readonly name: "floor" | "rear" | "wall" | "lid" | "front" | "side";
  readonly from: string;
  readonly outside?: Child;
  readonly children?: Child;
}) {
  return (
    <div class={`face ${props.name}`}>
      <div class="inside">
        <svg viewBox={`${props.from} 100 100`} aria-hidden="true">
          <use href="#sheet" />
        </svg>
        <div class="shade" />
      </div>
      {props.outside && (
        <div class="outside">
          <svg viewBox="0 0 100 100" aria-hidden="true">
            {props.outside}
          </svg>
        </div>
      )}
      {props.children}
    </div>
  );
}

// What comes out of the box, a piece of cut paper each, from the farthest to
// the nearest.
function Garden(props: { readonly site: string }) {
  return (
    <div class="garden">
      <div class="paper ferns">
        <svg viewBox="0 0 200 200" aria-hidden="true">
          <g class="deep">
            <use
              href="#fern"
              transform="translate(92 200) rotate(-30) scale(1.62)"
            />
            <use
              href="#fern"
              transform="translate(108 200) rotate(30) scale(-1.62 1.62)"
            />
          </g>
        </svg>
      </div>
      <div class="paper blades">
        <svg viewBox="0 0 200 200" aria-hidden="true">
          <g class="green">
            <use
              href="#blade"
              transform="translate(98 200) rotate(-54) scale(1.5)"
            />
            <use
              href="#blade"
              transform="translate(98 200) rotate(-16) scale(1.5 1.9)"
            />
            <use
              href="#blade"
              transform="translate(102 200) rotate(54) scale(-1.5 1.5)"
            />
            <use
              href="#blade"
              transform="translate(102 200) rotate(16) scale(-1.5 1.9)"
            />
          </g>
          <g class="deep">
            <use
              href="#blade-shade"
              transform="translate(98 200) rotate(-54) scale(1.5)"
            />
            <use
              href="#blade-shade"
              transform="translate(98 200) rotate(-16) scale(1.5 1.9)"
            />
            <use
              href="#blade-shade"
              transform="translate(102 200) rotate(54) scale(-1.5 1.5)"
            />
            <use
              href="#blade-shade"
              transform="translate(102 200) rotate(16) scale(-1.5 1.9)"
            />
          </g>
        </svg>
      </div>
      <div class="paper sun">
        <svg viewBox="0 0 100 100" aria-hidden="true">
          <circle class="yellow" cx="50" cy="50" r="50" />
        </svg>
      </div>
      <div class="paper site">
        <svg viewBox="0 0 120 140" aria-hidden="true">
          <rect class="cream" width="120" height="140" rx="4" />
          <rect class="sky" y="12" width="120" height="58" />
          <circle class="red" cx="9" cy="6" r="2.6" />
          <path class="menu-line" d="M76 6H86M91 6H99M104 6H112" />
          <text class="title" x="8" y="86">
            {props.site}
          </text>
          <path class="text-line" d="M8 93H56M8 98H46" />
          <rect class="red" x="86" y="80" width="26" height="12" rx="6" />
          <path class="button-line" d="M93 86H105" />
        </svg>
      </div>
      <div class="paper glasshouse">
        <svg viewBox="0 0 120 58" aria-hidden="true">
          <path
            class="glass"
            d="M22 58V48A38 32 0 0 1 98 48V58ZM53 17V14A7 5 0 0 1 67 14V17Z"
          />
          <path
            class="frame"
            d="M22 58V48A38 32 0 0 1 98 48V58ZM34 58V48A26 32 0 0 1 86 48V58M47 58V48A13 32 0 0 1 73 48V58M60 58V9M53 17V14A7 5 0 0 1 67 14V17ZM22 48H98M25.5 34H94.5M37 22.5H83"
          />
          <g class="green">
            <use
              href="#fern"
              transform="translate(40 58) rotate(-4) scale(.34)"
            />
            <use
              href="#fern"
              transform="translate(79 58) rotate(4) scale(-.36 .36)"
            />
          </g>
          <g class="deep">
            <use
              href="#leaf"
              transform="translate(30 58) rotate(-17) scale(.18 .14)"
            />
            <use
              href="#leaf"
              transform="translate(31 58) rotate(17) scale(.18 .16)"
            />
            <use
              href="#leaf"
              transform="translate(56 58) rotate(-28) scale(.24 .2)"
            />
            <use
              href="#leaf"
              transform="translate(58 58) rotate(-3) scale(.28 .27)"
            />
            <use
              href="#leaf"
              transform="translate(61 58) rotate(23) scale(.24 .2)"
            />
            <use
              href="#leaf"
              transform="translate(88 58) rotate(-17) scale(.18 .16)"
            />
            <use
              href="#leaf"
              transform="translate(90 58) rotate(17) scale(.18 .14)"
            />
          </g>
          <path class="frame" d="M54 58V42A6 6 0 0 1 66 42V58M60 36V58" />
        </svg>
      </div>
      <div class="paper red-flower">
        <svg viewBox="0 0 200 200" aria-hidden="true">
          <g class="fresh">
            <use
              href="#blade"
              transform="translate(90 200) rotate(-60) scale(1.3 1.05)"
            />
            <use
              href="#blade"
              transform="translate(88 200) rotate(-40) scale(1.2 .9)"
            />
          </g>
          <g class="green">
            <use
              href="#blade-shade"
              transform="translate(90 200) rotate(-60) scale(1.3 1.05)"
            />
            <use
              href="#blade-shade"
              transform="translate(88 200) rotate(-40) scale(1.2 .9)"
            />
          </g>
          <path class="stem" d="M92 200C78 162 54 136 33 112" />
          <g transform="translate(33 112)">
            <use class="red" href="#daisy" transform="rotate(11) scale(.2)" />
            <circle class="yellow" r="6" />
          </g>
        </svg>
      </div>
      <div class="paper pink-flower">
        <svg viewBox="0 0 200 200" aria-hidden="true">
          <g class="fresh">
            <use
              href="#blade"
              transform="translate(110 200) rotate(60) scale(-1.3 1.05)"
            />
            <use
              href="#blade"
              transform="translate(112 200) rotate(38) scale(-1.2 .94)"
            />
          </g>
          <g class="green">
            <use
              href="#blade-shade"
              transform="translate(110 200) rotate(60) scale(-1.3 1.05)"
            />
            <use
              href="#blade-shade"
              transform="translate(112 200) rotate(38) scale(-1.2 .94)"
            />
          </g>
          <path
            class="stem"
            d="M108 200C122 165 146 150 158 104M112 200C124 180 140 172 170 160"
          />
          <g transform="translate(158 104)">
            <use class="pink" href="#aster" transform="scale(.24)" />
            <circle class="red" r="7" />
          </g>
          <g transform="translate(170 160)">
            <use
              class="yellow"
              href="#daisy"
              transform="rotate(11) scale(.135)"
            />
            <circle class="red" r="4" />
          </g>
        </svg>
      </div>
    </div>
  );
}

// A flat sheet that says draft, which folds into a box that says box, opens,
// and lets a small site out. It is drawn open; home.css moves it. What is
// behind the site, the site and what is before it are three drawings one over
// the other, each turned as the others, so that no browser has to work out
// what passes before what. Decoration: everything it says is an example.
export function Folding(props: {
  // The title of the site that comes out.
  readonly site: string;
}) {
  return (
    <div class="scene" aria-hidden="true">
      <Shapes />
      <div class="place">
        <div class="turn">
          <div class="cast" />
          <Face name="floor" from="200 100" />
          <Face name="rear" from="200 0" />
          <Face name="wall" from="100 100">
            <Face
              name="lid"
              from="0 100"
              outside={<circle class="print" cx="50" cy="50" r="27" />}
            />
          </Face>
        </div>
      </div>
      <div class="place">
        <div class="turn">
          <Garden site={props.site} />
        </div>
      </div>
      <div class="place">
        <div class="turn">
          {/* The address goes round the corner of the two faces. */}
          <Face
            name="front"
            from="200 200"
            outside={
              <>
                <path class="print" d="M28 12V77.5" />
                <ellipse class="print" cx="53" cy="52" rx="25" ry="18" />
                <text class="address" x="95" y="92" text-anchor="end">
                  a1b2c3d4e5f6
                </text>
              </>
            }
          />
          <Face
            name="side"
            from="300 100"
            outside={
              <>
                <path class="print" d="M21 27L79 77M79 27L21 77" />
                <text class="address" x="5" y="92">
                  .prototypes.example
                </text>
              </>
            }
          />
        </div>
      </div>
    </div>
  );
}
