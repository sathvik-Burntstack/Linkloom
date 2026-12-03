/* The brand logo picker (Builder A): choose, validate, adjust, preview. Used by #setup and the Edit profile sheet.
   After a logo is chosen the frame turns into an adjuster, like the creator's photo picker: drag the logo (or use the
   arrow keys) to move it, and the Size slider (or + and -) to make it bigger or smaller. At size 1 the whole logo
   fits the square; smaller leaves more space round it, bigger crops it. Every change exports a square PNG (keeping a
   transparent background) and hands it to onChange, so the callers keep getting one data URL as before; live mode
   uploads it on save. "Adjust" reopens the adjuster from the original file, or from the saved logo when the browser
   is allowed to read it. */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Icon, Lq } from "@/shared/react/view";

const L = window.LLD;
const TYPES = { "image/png": 1, "image/jpeg": 1, "image/webp": 1, "image/svg+xml": 1 },
  MAX = 2 * 1024 * 1024,
  OUT = 640,
  ZMIN = 0.5,
  ZMAX = 3;
let n = 0;

/* where the logo sits in a square of side F: scaled so its long side fits at zoom 1, then moved by (cx, cy), the
   point of the logo at the frame's centre. A logo smaller than the frame stays inside it; a bigger one covers it. */
const place = (F, o) => {
  const w = o.img.naturalWidth || 300,
    h = o.img.naturalHeight || 300,
    sc = (F / Math.max(w, h)) * o.zoom,
    W = w * sc,
    H = h * sc;
  const clamp = (v, size) =>
    size <= F ? Math.min(F - size, Math.max(0, v)) : Math.min(0, Math.max(F - size, v));
  return { W, H, ox: clamp(F / 2 - o.cx * W, W), oy: clamp(F / 2 - o.cy * H, H) };
};

/** `value` is the logo URL (or null); `initials` is what the empty frame shows. */
export function LogoPicker({ value, onChange, initials }) {
  const id = useRef(null);
  if (!id.current) id.current = "lg" + ++n;
  const [err, setErr] = useState("");
  const [adj, setAdj] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [busy, setBusy] = useState(false);
  const st = useRef({ img: null, jpeg: false, zoom: 1, cx: 0.5, cy: 0.5, drag: null, t: 0 });
  const file = useRef(null),
    pick = useRef(null),
    frame = useRef(null),
    img = useRef(null),
    adjBtn = useRef(null);

  const layout = () => {
    const o = st.current;
    if (!o.img || !frame.current || !img.current) return;
    const F = frame.current.clientWidth || 160,
      r = place(F, o);
    o.cx = (F / 2 - r.ox) / r.W;
    o.cy = (F / 2 - r.oy) / r.H;
    img.current.style.width = r.W + "px";
    img.current.style.height = r.H + "px";
    img.current.style.transform = `translate(${r.ox}px,${r.oy}px)`;
  };
  /* the adjusted logo as a square image: PNG keeps a transparent background; a JPG gets a white one */
  const exportURL = () => {
    const o = st.current;
    const c = document.createElement("canvas");
    c.width = c.height = OUT;
    const g = c.getContext("2d");
    if (o.jpeg) {
      g.fillStyle = "#fff";
      g.fillRect(0, 0, OUT, OUT);
    }
    const r = place(OUT, o);
    g.drawImage(o.img, r.ox, r.oy, r.W, r.H);
    return o.jpeg ? c.toDataURL("image/jpeg", 0.9) : c.toDataURL("image/png");
  };
  /* hand the adjusted logo to the form, a moment after the last change so a drag doesn't export every frame */
  const commit = (now = false) => {
    const o = st.current;
    clearTimeout(o.t);
    const run = () => {
      if (!o.img) return;
      try {
        onChange(exportURL());
      } catch (e) {
        setErr("This logo can't be adjusted here. Upload the file again to adjust it.");
        setAdj(false);
      }
    };
    if (now) run();
    else o.t = setTimeout(run, 160);
  };
  const changed = () => {
    layout();
    commit();
  };
  const begin = (url, jpeg, cross) =>
    new Promise(res => {
      const im = new Image();
      if (cross) im.crossOrigin = "anonymous";
      im.onload = () => {
        const o = st.current;
        o.img = im;
        o.jpeg = jpeg;
        o.zoom = 1;
        o.cx = 0.5;
        o.cy = 0.5;
        setZoom(1);
        img.current.src = url;
        setAdj(true);
        res(true);
      };
      im.onerror = () => res(false);
      im.src = url;
    });

  useLayoutEffect(() => {
    if (adj) {
      layout();
      frame.current && frame.current.focus({ preventScroll: true });
    }
  }, [adj]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const ro = new ResizeObserver(() => layout());
    ro.observe(frame.current);
    const o = st.current;
    return () => {
      ro.disconnect();
      clearTimeout(o.t);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const choose = f => {
    if (!f) return;
    if (!TYPES[f.type])
      return setErr(
        `That file is ${f.type ? "a " + (f.type.split("/")[1] || "different").toUpperCase() + " file" : "not an image"}. Use PNG, JPG, WebP or SVG.`,
      );
    if (f.size > MAX) return setErr(`That logo is ${(f.size / 1048576).toFixed(1)} MB. Use one under 2 MB.`);
    if (!f.size) return setErr("That file is empty. Try another logo.");
    const rd = new FileReader();
    rd.onerror = () => setErr("We couldn't read that file. Try another logo.");
    rd.onload = () => {
      const im = new Image();
      im.onload = () => {
        if (f.type !== "image/svg+xml" && Math.min(im.naturalWidth, im.naturalHeight) < 64)
          return setErr(
            `That logo is only ${im.naturalWidth} × ${im.naturalHeight} px. Use one at least 64 px on each side.`,
          );
        setErr("");
        begin(rd.result, f.type === "image/jpeg").then(ok => {
          if (!ok) return setErr("We couldn't open that image. Try another file.");
          commit(true);
          L.motion && L.motion.bump && L.motion.bump(frame.current);
        });
      };
      im.onerror = () => setErr("We couldn't open that image. Try another file.");
      im.src = rd.result;
    };
    rd.readAsDataURL(f);
  };
  /* "Adjust" on a logo that isn't open in the adjuster: the saved one (if the browser may read it) */
  const reopen = async () => {
    if (st.current.img) return setAdj(true);
    setBusy(true);
    const ok = await begin(
      value,
      /\.jpe?g(\?|$)|^data:image\/jpeg/i.test(value || ""),
      !/^data:/.test(value),
    );
    setBusy(false);
    if (!ok) return setErr("This logo can't be adjusted here. Upload the file again to adjust it.");
    try {
      exportURL();
      setErr("");
    } catch (e) {
      st.current.img = null;
      setAdj(false);
      setErr("This logo can't be adjusted here. Upload the file again to adjust it.");
    }
  };
  const setZ = z => {
    st.current.zoom = z;
    setZoom(z);
    changed();
  };
  const done = () => {
    commit(true);
    setAdj(false);
    adjBtn.current ? adjBtn.current.focus() : pick.current && pick.current.focus();
  };
  const k = id.current;
  const endDrag = () => {
    st.current.drag = null;
    frame.current.classList.remove("is-drag");
  };
  return (
    <div className={`profile-lg${adj ? " is-adj" : ""}`}>
      <div
        className={`profile-lg-frame${value ? " has-img" : ""}${adj ? " is-adj" : ""}`}
        data-frame=""
        ref={frame}
        tabIndex={adj ? 0 : undefined}
        role={adj ? "group" : undefined}
        aria-roledescription={adj ? "logo adjuster" : undefined}
        aria-label={
          adj
            ? "Logo position. Drag or use the arrow keys to move it, plus or minus to resize it."
            : undefined
        }
        aria-hidden={adj ? undefined : "true"}
        onPointerDown={e => {
          if (!adj) return;
          st.current.drag = { x: e.clientX, y: e.clientY };
          frame.current.setPointerCapture(e.pointerId);
          frame.current.classList.add("is-drag");
        }}
        onPointerMove={e => {
          const o = st.current;
          if (!o.drag) return;
          const r = place(frame.current.clientWidth, o);
          o.cx -= (e.clientX - o.drag.x) / r.W;
          o.cy -= (e.clientY - o.drag.y) / r.H;
          o.drag = { x: e.clientX, y: e.clientY };
          changed();
        }}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onKeyDown={e => {
          if (!adj) return;
          const o = st.current;
          const r = place(frame.current.clientWidth, o),
            step = 6;
          const d = {
            ArrowLeft: [step, 0],
            ArrowRight: [-step, 0],
            ArrowUp: [0, step],
            ArrowDown: [0, -step],
          }[e.key];
          if (d) {
            e.preventDefault();
            o.cx -= d[0] / r.W;
            o.cy -= d[1] / r.H;
            changed();
          } else if (e.key === "+" || e.key === "=") {
            e.preventDefault();
            setZ(Math.min(ZMAX, +(o.zoom + 0.1).toFixed(2)));
          } else if (e.key === "-") {
            e.preventDefault();
            setZ(Math.max(ZMIN, +(o.zoom - 0.1).toFixed(2)));
          } else if (e.key === "Enter") {
            e.preventDefault();
            done();
          }
        }}
      >
        <img className="profile-lg-adj" alt="" draggable="false" hidden={!adj} ref={img} />
        {adj ? null : value ? <img src={value} alt="" /> : <span>{initials}</span>}
      </div>
      <div className="profile-lg-side">
        <p className="t-label" id={`${k}-l`}>
          Logo
        </p>
        <div className="row wrap">
          <Lq
            className="lq-s lq-sm"
            data-pick=""
            aria-describedby={`${k}-l ${k}-h`}
            ref={pick}
            onClick={() => file.current.click()}
          >
            <Icon n="upload" className="ic" />
            <span data-pl="">{value ? "Replace logo" : "Upload logo"}</span>
          </Lq>
          {value && !adj ? (
            <Lq
              className="lq-s lq-sm"
              data-adjust=""
              ref={adjBtn}
              disabled={busy}
              aria-busy={busy ? "true" : undefined}
              onClick={reopen}
            >
              <Icon n="edit" className="ic" />
              {busy ? "Opening…" : "Adjust"}
            </Lq>
          ) : null}
          <Lq
            className="lq-s lq-sm"
            data-rm=""
            hidden={!value}
            onClick={() => {
              const o = st.current;
              clearTimeout(o.t);
              o.img = null;
              setAdj(false);
              onChange(null);
              setErr("");
              pick.current.focus();
            }}
          >
            Remove<span className="sr-only"> logo</span>
          </Lq>
        </div>
        <input
          className="sr-only"
          type="file"
          accept="image/png,image/jpeg,image/webp,image/svg+xml"
          tabIndex={-1}
          aria-label="Logo file"
          data-file=""
          ref={file}
          onChange={e => {
            const f = e.target.files && e.target.files[0];
            e.target.value = "";
            choose(f);
          }}
        />
        {adj ? (
          <>
            <div className="profile-lg-zoom" data-zoomrow="">
              <label htmlFor={`${k}-z`}>Size</label>
              <input
                type="range"
                id={`${k}-z`}
                min={ZMIN}
                max={ZMAX}
                step="0.01"
                value={zoom}
                onChange={e => setZ(+e.target.value)}
              />
              <Lq className="lq-s lq-sm" data-adjdone="" onClick={done}>
                <Icon n="check" className="ic" />
                Done
              </Lq>
            </div>
            <p className="help" id={`${k}-h`}>
              Drag the logo to move it. Use Size to fit it in the square.
            </p>
          </>
        ) : (
          <p className="help" id={`${k}-h`}>
            PNG, JPG, WebP or SVG, up to 2 MB. A square logo on a plain background looks best.
          </p>
        )}
        <p className="err" aria-live="polite" data-err="">
          {err}
        </p>
      </div>
    </div>
  );
}
