// Reolink catalogue. FOV values taken from reolink.com product specs; always verify on the official page.
// Each model has one or more lens/zoom variants; selecting a variant sets the camera H/V angles.
const IMG = "https://home-cdn.reolink.us/wp-content/uploads/";

export const REOLINK_CATALOG = [
  { slug: "rlc-510a", name: "RLC-510A", type: "Bullet PoE 5MP", image: IMG + "assets/2020/07/rlc-510a-340.png",
    variants: [{ id: "4mm", label: "4 mm", h: 80, v: 42 }] },
  { slug: "rlc-520a", name: "RLC-520A", type: "Dome PoE 5MP", image: IMG + "2023/03/200425451679286345.2149.png",
    variants: [{ id: "4mm", label: "4 mm", h: 80, v: 42 }] },
  { slug: "rlc-810a", name: "RLC-810A", type: "Bullet PoE 4K", image: IMG + "assets/2020/07/rlc-810a-340.png",
    variants: [
      { id: "4mm", label: "4 mm", h: 87, v: 44 },
      { id: "2.8mm", label: "2.8 mm", h: 101, v: 55 },
      { id: "6mm", label: "6 mm", h: 53, v: 33 },
    ] },
  { slug: "rlc-811a", name: "RLC-811A", type: "Bullet PoE 4K 5x zoom", image: IMG + "2021/03/080246041615171564.3424.png",
    variants: [
      { id: "wide", label: "Wide (2.7 mm)", h: 105, v: 55 },
      { id: "tele", label: "Tele (13.5 mm)", h: 31, v: 17 },
    ] },
  { slug: "rlc-820a", name: "RLC-820A", type: "Dome PoE 4K", image: IMG + "2023/03/200425471679286347.6671.png",
    variants: [{ id: "4mm", label: "4 mm", h: 87, v: 44 }] },
  { slug: "rlc-840a", name: "RLC-840A", type: "Turret PoE 4K", image: IMG + "2023/12/210300111703127611.4476.png",
    variants: [{ id: "2.8mm", label: "2.8 mm", h: 105, v: 56 }] },
  { slug: "rlc-843a", name: "RLC-843A", type: "Turret PoE 4K 5x zoom", image: IMG + "2023/12/110241451702262505.8584.png",
    variants: [
      { id: "wide", label: "Wide (2.7 mm)", h: 105, v: 55 },
      { id: "tele", label: "Tele (13.5 mm)", h: 31, v: 17 },
    ] },
  { slug: "rlc-811wa", name: "RLC-811WA", type: "Bullet WiFi 4K 5x zoom", image: IMG + "2023/08/170659291692255569.2266.png",
    variants: [
      { id: "wide", label: "Wide", h: 105, v: 55 },
      { id: "tele", label: "Tele", h: 31, v: 17 },
    ] },
  { slug: "rlc-1212a", name: "RLC-1212A", type: "Bullet PoE 12MP", image: IMG + "2022/01/210404441642737884.1225.png",
    variants: [{ id: "4mm", label: "4 mm", h: 97, v: 50 }] },
  { slug: "rlc-1224a", name: "RLC-1224A", type: "Dome PoE 12MP", image: IMG + "2022/01/210404571642737897.3887.png",
    variants: [{ id: "4mm", label: "4 mm", h: 93, v: 49 }] },
  { slug: "rlc-1240a", name: "RLC-1240A", type: "Turret PoE 12MP", image: IMG + "2024/04/1240A-1pack.png",
    variants: [{ id: "2.8mm", label: "2.8 mm", h: 115, v: 59 }] },
  { slug: "reolink-duo-3-poe", name: "Reolink Duo 3 PoE", type: "Dual-lens panoramic PoE 16MP", image: IMG + "2024/01/050342161704426136.719.png",
    variants: [{ id: "pano", label: "Panoramic", h: 180, v: 55 }] },
  { slug: "reolink-duo-3v-poe", name: "Reolink Duo 3V PoE", type: "Dual-lens panoramic PoE", image: IMG + "2024/06/Duo-3V-poE-1pack.png",
    variants: [{ id: "pano", label: "Panoramic", h: 180, v: 53 }] },
  { slug: "reolink-trackmix-poe", name: "Reolink TrackMix PoE", type: "Dual-lens PTZ tracking PoE", image: IMG + "2023/07/240659471690181987.3433.png",
    variants: [
      { id: "wide", label: "Wide lens (2.8 mm)", h: 104, v: 60 },
      { id: "tele", label: "Tele lens (8 mm)", h: 38, v: 21 },
    ] },
  { slug: "omvi-3i-poe", name: "OMVI 3i PoE", type: "Dual-view PoE", image: "https://home-cdn.reolink.us/shop/public/media/1781511159005-ieAT.png",
    variants: [
      { id: "upper", label: "Upper camera (2.8 mm)", h: 180, v: 65 },
      { id: "lower", label: "Lower camera (6 mm)", h: 55, v: 30 },
    ] },
  { slug: "e1-outdoor", name: "E1 Outdoor", type: "PTZ WiFi 3x zoom", image: IMG + "2021/03/080253371615172017.2583.png",
    variants: [
      { id: "wide", label: "Wide (2.8 mm)", h: 90, v: 53 },
      { id: "tele", label: "Tele (8 mm)", h: 50, v: 30 },
    ] },
  { slug: "e1-outdoor-pro", name: "E1 Outdoor Pro", type: "PTZ WiFi 4K 3x zoom", image: IMG + "2023/05/160805511684224351.237.png",
    variants: [
      { id: "wide", label: "Wide (2.8 mm)", h: 94, v: 53 },
      { id: "tele", label: "Tele (8 mm)", h: 50, v: 30 },
    ] },
  { slug: "e1", name: "E1", type: "Indoor PT WiFi", image: "https://home-cdn.reolink.us/shop/public/media/1762845588668-GluZ.png",
    variants: [{ id: "4mm", label: "4 mm", h: 84, v: 45 }] },
  { slug: "argus-4-pro", name: "Argus 4 Pro", type: "Battery/Solar WiFi 4K 180°", image: IMG + "2024/06/argus-4-pro-whitesolar-panel-2-white.png",
    variants: [{ id: "pano", label: "Panoramic", h: 180, v: 50 }] },
  { slug: "argus-pt", name: "Argus PT", type: "Battery PT WiFi", image: IMG + "2023/09/150817351694765855.1319.png",
    variants: [{ id: "std", label: "Standard", h: 90, v: 47 }] },
  { slug: "reolink-go-plus", name: "Reolink Go Plus", type: "4G LTE battery", image: IMG + "2025/03/Reolink-Go-Plus-Solar-Panel-White.png",
    variants: [{ id: "2.8mm", label: "2.8 mm", h: 105, v: 55 }] },
];

// Approximate horizontal sensor resolution (px) per model, used for DORI pixel-density estimates.
const RES = {
  "rlc-510a": 2560, "rlc-520a": 2560, "rlc-810a": 3840, "rlc-811a": 3840, "rlc-820a": 3840, "rlc-840a": 3840,
  "rlc-843a": 3840, "rlc-811wa": 3840, "rlc-1212a": 4512, "rlc-1224a": 4512, "rlc-1240a": 4512,
  "reolink-duo-3-poe": 7680, "reolink-duo-3v-poe": 7680, "reolink-trackmix-poe": 3840, "omvi-3i-poe": 3840,
  "e1-outdoor": 2560, "e1-outdoor-pro": 3840, "e1": 2304, "argus-4-pro": 7680, "argus-pt": 2560, "reolink-go-plus": 2560,
};
for (const m of REOLINK_CATALOG) m.res = RES[m.slug] || 2560;

// Power/connection type: "poe", "wifi" (mains powered) or "battery" (battery/solar wireless).
const POWER = {
  "rlc-811wa": "wifi", "e1-outdoor": "wifi", "e1-outdoor-pro": "wifi", e1: "wifi",
  "argus-4-pro": "battery", "argus-pt": "battery", "reolink-go-plus": "battery",
};
for (const m of REOLINK_CATALOG) m.power = POWER[m.slug] || "poe";

export const productUrl = (slug) => `https://reolink.com/product/${slug}/`;
export const findModel = (slug) => REOLINK_CATALOG.find((m) => m.slug === slug);
