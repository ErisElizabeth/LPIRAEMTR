(() => {
  "use strict";

  const DAY_MS = 86400000;
  const JULIAN_YEAR_S = 31557600;
  const LUNAR_DISTANCE_M = 384400000;
  const DENSITY_ASSUMPTION_KG_M3 = 3000;
  const FEED_DAYS = 7;
  const NEO_FEED = "https://api.nasa.gov/neo/rest/v1/feed";
  const NASA_API_KEY = "DEMO_KEY";

  const RECURRENCE_BANDS = [
    {
      label: "LOCALIZED ATMOSPHERIC DISRUPTION",
      lastEvent: "CHELYABINSK AIRBURST",
      lastDate: "2013-02-15T03:20:00Z",
      recurrenceYears: 60,
      basis: "≈20 m atmospheric-entry class"
    },
    {
      label: "REGIONAL SURFACE DEVASTATION",
      lastEvent: "TUNGUSKA AIRBURST",
      lastDate: "1908-06-30T00:14:00Z",
      recurrenceYears: 1300,
      basis: "≈60 m airburst class"
    },
    {
      label: "CONTINENTAL-SCALE EFFECT EVENT",
      lastEvent: "ZHAMANSHIN-CLASS CRATER PROXY",
      yearsAgo: 900000,
      recurrenceYears: 440000,
      basis: "≈1 km impact-flux proxy"
    },
    {
      label: "GLOBAL CLIMATIC PERTURBATION",
      lastEvent: "CHICXULUB IMPACT STRUCTURE",
      yearsAgo: 66000000,
      recurrenceYears: 100000000,
      basis: "multi-kilometre climatic forcing class"
    },
    {
      label: "MASS-BIOSPHERIC TERMINATION CLASS",
      lastEvent: "K-Pg BOUNDARY IMPACT",
      yearsAgo: 66000000,
      recurrenceYears: 100000000,
      basis: "impact-associated mass-extinction marker"
    }
  ];

  const el = {
    acquisitionOverlay: document.getElementById("acquisitionOverlay"),
    overlayStatus: document.getElementById("overlayStatus"),
    refreshButton: document.getElementById("refreshButton"),
    feedStatus: document.getElementById("feedStatus"),
    eventStatus: document.getElementById("eventStatus"),
    recurrenceStatus: document.getElementById("recurrenceStatus"),
    sourceMode: document.getElementById("sourceMode"),
    eventCountdown: document.getElementById("eventCountdown"),
    objectName: document.getElementById("objectName"),
    objectId: document.getElementById("objectId"),
    hazardFlag: document.getElementById("hazardFlag"),
    absoluteMagnitude: document.getElementById("absoluteMagnitude"),
    diameterRange: document.getElementById("diameterRange"),
    massRange: document.getElementById("massRange"),
    energyRange: document.getElementById("energyRange"),
    approachStatus: document.getElementById("approachStatus"),
    relativeVelocity: document.getElementById("relativeVelocity"),
    missDistance: document.getElementById("missDistance"),
    approachOrigin: document.getElementById("approachOrigin"),
    orbitingBody: document.getElementById("orbitingBody"),
    approachCanvas: document.getElementById("approachCanvas"),
    canvasStatus: document.getElementById("canvasStatus"),
    lunarDistance: document.getElementById("lunarDistance"),
    objectCount: document.getElementById("objectCount"),
    hazardCount: document.getElementById("hazardCount"),
    feedWindow: document.getElementById("feedWindow"),
    recurrenceGrid: document.getElementById("recurrenceGrid"),
    statisticalState: document.getElementById("statisticalState"),
    tableStatus: document.getElementById("tableStatus"),
    objectBody: document.getElementById("objectBody")
  };

  const state = {
    objects: [],
    currentObject: null,
    source: "PENDING",
    feedWindow: "",
    animationHandle: 0
  };

  function setText(node, value) {
    node.textContent = value;
  }

  function finite(value) {
    return Number.isFinite(value);
  }

  function numberFrom(value) {
    const parsed = Number(value);
    return finite(parsed) ? parsed : NaN;
  }

  function signMinus(value) {
    return Object.is(value, -0) || value < 0 ? "−" : "";
  }

  function formatNumber(value, decimals = 2) {
    if (!finite(value)) return "--";
    return `${signMinus(value)}${Math.abs(value).toFixed(decimals)}`;
  }

  function superscript(value) {
    const map = { "-": "⁻", "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴", "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹" };
    return String(value).split("").map((char) => map[char] || char).join("");
  }

  function formatScientific(value, decimals = 3, unit = "") {
    if (!finite(value)) return unit ? `-- ${unit}` : "--";
    if (value === 0) return unit ? `0 ${unit}` : "0";
    const exponent = Math.floor(Math.log10(Math.abs(value)));
    const coefficient = value / 10 ** exponent;
    const text = `${formatNumber(coefficient, decimals)} × 10${superscript(exponent)}`;
    return unit ? `${text} ${unit}` : text;
  }

  function formatAdaptive(value, decimals = 3, unit = "") {
    if (!finite(value)) return unit ? `-- ${unit}` : "--";
    const abs = Math.abs(value);
    if (abs !== 0 && (abs >= 100000 || abs < 0.001)) return formatScientific(value, decimals, unit);
    const text = abs >= 1000 ? formatNumber(value, 1) : formatNumber(value, decimals);
    return unit ? `${text} ${unit}` : text;
  }

  function formatKs(seconds) {
    return formatAdaptive(seconds / 1000, 3, "ks");
  }

  function formatUtcKs(date) {
    if (!(date instanceof Date) || !finite(date.getTime())) return "-- ks UTC";
    const midnight = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
    return `${formatAdaptive((date.getTime() - midnight) / 1000000, 5)} ks UTC`;
  }

  function formatDate(date) {
    return date.toISOString().slice(0, 10);
  }

  function formatInterval(seconds, signed = false) {
    const sign = signed && seconds >= 0 ? "+" : "";
    const abs = Math.abs(seconds);
    const value = abs < 1e12 ? seconds / 1e9 : seconds / 1e15;
    const unit = abs < 1e12 ? "Gs" : "Ps";
    return `${sign}${formatNumber(value, 3)} ${unit}`;
  }

  function neoFeedUrl(startDate, endDate) {
    const params = new URLSearchParams({
      start_date: startDate,
      end_date: endDate,
      api_key: NASA_API_KEY
    });
    return `${NEO_FEED}?${params.toString()}`;
  }

  async function fetchJson(url) {
    const response = await fetch(url, { headers: { accept: "application/json" } });
    if (!response.ok) throw new Error(`NEOWS BUS ${response.status}`);
    return response.json();
  }

  async function loadNeoFeed() {
    const start = new Date();
    const end = new Date(start.getTime() + FEED_DAYS * DAY_MS);
    const startDate = formatDate(start);
    const endDate = formatDate(end);
    setText(el.overlayStatus, `NEOWS WINDOW ${startDate} / ${endDate}`);
    const data = await fetchJson(neoFeedUrl(startDate, endDate));
    const objects = normalizeFeed(data);
    if (!objects.length) throw new Error("NEOWS OBJECT REGISTER EMPTY");
    return { objects, source: "NASA NEOWS", window: `${startDate} / ${endDate}` };
  }

  function normalizeFeed(data) {
    const grouped = data.near_earth_objects || {};
    return Object.values(grouped)
      .flat()
      .map(normalizeNeo)
      .filter(Boolean)
      .sort((a, b) => a.approachTime - b.approachTime || a.missDistanceM - b.missDistanceM);
  }

  function normalizeNeo(neo) {
    const approach = (neo.close_approach_data || [])
      .filter((item) => !item.orbiting_body || item.orbiting_body === "Earth")
      .sort((a, b) => Number(a.epoch_date_close_approach) - Number(b.epoch_date_close_approach))[0];
    if (!approach) return null;
    const diam = neo.estimated_diameter?.meters || {};
    const minDiameterM = numberFrom(diam.estimated_diameter_min);
    const maxDiameterM = numberFrom(diam.estimated_diameter_max);
    const speedMps = numberFrom(approach.relative_velocity?.kilometers_per_second) * 1000;
    const missDistanceM = numberFrom(approach.miss_distance?.kilometers) * 1000;
    const approachTime = new Date(Number(approach.epoch_date_close_approach));
    const massMin = sphereMass(minDiameterM);
    const massMax = sphereMass(maxDiameterM);
    return {
      id: String(neo.id || "--"),
      name: cleanName(neo.name || "--"),
      absoluteMagnitude: numberFrom(neo.absolute_magnitude_h),
      hazardous: Boolean(neo.is_potentially_hazardous_asteroid),
      minDiameterM,
      maxDiameterM,
      massMin,
      massMax,
      energyMin: kineticEnergy(massMin, speedMps),
      energyMax: kineticEnergy(massMax, speedMps),
      speedMps,
      missDistanceM,
      approachTime,
      orbitingBody: approach.orbiting_body || "Earth",
      jplUrl: neo.nasa_jpl_url || ""
    };
  }

  function cleanName(value) {
    return String(value).replace(/[()]/g, "").trim();
  }

  function sphereMass(diameterM) {
    if (!finite(diameterM)) return NaN;
    const radius = diameterM / 2;
    return 4 / 3 * Math.PI * radius ** 3 * DENSITY_ASSUMPTION_KG_M3;
  }

  function kineticEnergy(massKg, velocityMps) {
    if (!finite(massKg) || !finite(velocityMps)) return NaN;
    return 0.5 * massKg * velocityMps ** 2;
  }

  function chooseCurrentEvent(objects) {
    const now = Date.now();
    return objects.find((object) => object.approachTime.getTime() >= now) || objects[0] || null;
  }

  function sampleData() {
    const now = Date.now();
    const base = [
      sampleObject("SYNTH-0001", "SYNTHETIC APOLLO-CLASS OBJECT", 23.7, 42, 94, 18720, 9.8e8, now + 18 * 3600000, false),
      sampleObject("SYNTH-0002", "SYNTHETIC ATEN-CLASS OBJECT", 21.4, 120, 270, 24800, 2.2e9, now + 42 * 3600000, true),
      sampleObject("SYNTH-0003", "SYNTHETIC AMOR-CLASS OBJECT", 25.8, 18, 40, 11200, 5.8e9, now + 5 * DAY_MS, false)
    ];
    return { objects: base, source: "SYNTHETIC FALLBACK", window: "SYNTHETIC / 7 d" };
  }

  function sampleObject(id, name, h, dMin, dMax, velocity, missDistance, epoch, hazardous) {
    const minMass = sphereMass(dMin);
    const maxMass = sphereMass(dMax);
    return {
      id,
      name,
      absoluteMagnitude: h,
      hazardous,
      minDiameterM: dMin,
      maxDiameterM: dMax,
      massMin: minMass,
      massMax: maxMass,
      energyMin: kineticEnergy(minMass, velocity),
      energyMax: kineticEnergy(maxMass, velocity),
      speedMps: velocity,
      missDistanceM: missDistance,
      approachTime: new Date(epoch),
      orbitingBody: "Earth",
      jplUrl: ""
    };
  }

  function paintDataset(dataset) {
    state.objects = dataset.objects;
    state.currentObject = chooseCurrentEvent(dataset.objects);
    state.source = dataset.source;
    state.feedWindow = dataset.window;
    const object = state.currentObject;
    const hazards = dataset.objects.filter((item) => item.hazardous).length;

    setText(el.feedStatus, dataset.source.includes("SYNTHETIC") ? "NEOWS BUS: SYNTHETIC" : "NEOWS BUS: HOT");
    setText(el.sourceMode, `SOURCE: ${dataset.source}`);
    setText(el.eventStatus, object ? `PROXIMITY EVENT: ${object.id}` : "PROXIMITY EVENT: ABSENT");
    setText(el.objectCount, String(dataset.objects.length));
    setText(el.hazardCount, String(hazards));
    setText(el.feedWindow, dataset.window);
    setText(el.canvasStatus, "RETURN FIELD: RESOLVED");

    if (object) paintCurrentObject(object);
    paintObjectTable(dataset.objects);
    paintRecurrence();
    drawApproach(performance.now());
  }

  function paintCurrentObject(object) {
    setText(el.objectName, object.name);
    setText(el.objectId, object.id);
    setText(el.hazardFlag, object.hazardous ? "TRUE" : "FALSE");
    el.hazardFlag.classList.toggle("hazard", object.hazardous);
    setText(el.absoluteMagnitude, formatNumber(object.absoluteMagnitude, 2));
    setText(el.diameterRange, `${formatAdaptive(object.minDiameterM, 2, "m")} / ${formatAdaptive(object.maxDiameterM, 2, "m")}`);
    setText(el.massRange, `${formatScientific(object.massMin, 3, "kg")} / ${formatScientific(object.massMax, 3, "kg")}`);
    setText(el.energyRange, `${formatScientific(object.energyMin, 3, "J")} / ${formatScientific(object.energyMax, 3, "J")}`);
    setText(el.relativeVelocity, formatAdaptive(object.speedMps, 3, "m·s⁻¹"));
    setText(el.missDistance, formatScientific(object.missDistanceM, 3, "m"));
    setText(el.approachOrigin, formatUtcKs(object.approachTime));
    setText(el.orbitingBody, String(object.orbitingBody || "Earth").toUpperCase());
    setText(el.approachStatus, "GEOMETRY: RESOLVED");
    setText(el.lunarDistance, formatNumber(object.missDistanceM / LUNAR_DISTANCE_M, 3));
  }

  function updateCountdown() {
    const object = state.currentObject;
    if (!object) {
      setText(el.eventCountdown, "-- ks");
      return;
    }
    const seconds = (object.approachTime.getTime() - Date.now()) / 1000;
    setText(el.eventCountdown, formatKs(seconds));
  }

  function paintObjectTable(objects) {
    el.objectBody.replaceChildren();
    for (const object of objects.slice(0, 18)) {
      const tr = document.createElement("tr");
      [
        object.name,
        formatUtcKs(object.approachTime),
        formatScientific(object.missDistanceM, 3, "m"),
        formatAdaptive(object.speedMps, 3, "m·s⁻¹"),
        `${formatNumber(object.minDiameterM, 1)} / ${formatNumber(object.maxDiameterM, 1)} m`,
        object.hazardous ? "TRUE" : "FALSE"
      ].forEach((value, index) => {
        const td = document.createElement("td");
        td.textContent = value;
        if (index === 5 && object.hazardous) td.classList.add("hazard");
        tr.appendChild(td);
      });
      el.objectBody.appendChild(tr);
    }
    setText(el.tableStatus, `REGISTER: ${objects.length} OBJECTS`);
  }

  function paintRecurrence() {
    el.recurrenceGrid.replaceChildren();
    let overdueCount = 0;
    for (const band of RECURRENCE_BANDS) {
      const model = recurrenceModel(band);
      if (model.displacementS < 0) overdueCount += 1;
      const card = document.createElement("div");
      card.className = `recurrence-card${model.displacementS < 0 ? " overdue" : ""}`;
      card.append(
        textNode("h3", band.label),
        fieldNode("LAST DEFENSIBLE HISTORICAL EVENT", band.lastEvent),
        fieldNode("MEAN RECURRENCE INTERVAL", formatInterval(model.recurrenceS)),
        fieldNode("ELAPSED INTERVAL", formatInterval(model.elapsedS)),
        fieldNode("EXPECTED-NEXT-EVENT DISPLACEMENT", formatInterval(model.displacementS, true), "displacement"),
        fieldNode("STATISTICAL INTERVAL STATE", model.displacementS < 0 ? "EXPECTATION EXCEEDED" : "NOMINAL"),
        fieldNode("MODEL BASIS", band.basis)
      );
      el.recurrenceGrid.appendChild(card);
    }
    setText(el.recurrenceStatus, overdueCount ? `RECURRENCE MODEL: ${overdueCount} EXCEEDED` : "RECURRENCE MODEL: NOMINAL");
    setText(el.statisticalState, overdueCount ? "STATISTICAL INTERVAL STATE: EXPECTATION EXCEEDED" : "STATISTICAL INTERVAL STATE: NOMINAL");
  }

  function textNode(tag, text) {
    const node = document.createElement(tag);
    node.textContent = text;
    return node;
  }

  function fieldNode(label, value, className = "") {
    const wrapper = document.createElement("div");
    const labelNode = document.createElement("span");
    const valueNode = document.createElement("strong");
    labelNode.textContent = label;
    valueNode.textContent = value;
    if (className) valueNode.className = className;
    wrapper.append(labelNode, valueNode);
    return wrapper;
  }

  function recurrenceModel(band) {
    const recurrenceS = band.recurrenceYears * JULIAN_YEAR_S;
    let elapsedS;
    if (band.lastDate) {
      elapsedS = Math.max(0, (Date.now() - new Date(band.lastDate).getTime()) / 1000);
    } else {
      elapsedS = band.yearsAgo * JULIAN_YEAR_S;
    }
    return {
      recurrenceS,
      elapsedS,
      displacementS: recurrenceS - elapsedS
    };
  }

  function drawApproach(timestamp) {
    const canvas = el.approachCanvas;
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    const width = Math.max(1, Math.floor(rect.width * dpr));
    const height = Math.max(1, Math.floor(rect.height * dpr));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }

    const ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, width, height);
    ctx.save();
    ctx.scale(dpr, dpr);
    const w = rect.width;
    const h = rect.height;
    const earthX = w * 0.7;
    const earthY = h * 0.5;
    const object = state.currentObject;
    const phase = timestamp / 1000;

    ctx.strokeStyle = "rgba(114, 247, 242, 0.25)";
    ctx.lineWidth = 1;
    for (let radius = 54; radius <= 190; radius += 34) {
      ctx.beginPath();
      ctx.arc(earthX, earthY, radius, 0, Math.PI * 2);
      ctx.stroke();
    }

    if (object) {
      const ld = Math.max(0.08, Math.min(7, object.missDistanceM / LUNAR_DISTANCE_M));
      const approachY = earthY - Math.min(150, ld * 28);
      ctx.beginPath();
      ctx.moveTo(20, approachY + Math.sin(phase) * 8);
      ctx.bezierCurveTo(w * 0.28, approachY - 50, earthX - 180, earthY + 90, earthX + 140, earthY - 40);
      ctx.strokeStyle = object.hazardous ? "rgba(255, 111, 89, 0.86)" : "rgba(141, 255, 122, 0.82)";
      ctx.lineWidth = 2;
      ctx.shadowColor = ctx.strokeStyle;
      ctx.shadowBlur = 14;
      ctx.stroke();
      ctx.shadowBlur = 0;

      for (let i = 0; i < 7; i += 1) {
        const x = ((timestamp / (9 + i) + i * 93) % (w + 90)) - 60;
        const y = approachY + Math.sin((x / 80) + i) * 28;
        ctx.beginPath();
        ctx.arc(x, y, 2.5 + (i % 3), 0, Math.PI * 2);
        ctx.fillStyle = i === 0 && object.hazardous ? "rgba(255, 111, 89, 0.9)" : "rgba(255, 204, 98, 0.74)";
        ctx.fill();
      }
    }

    ctx.fillStyle = "rgba(255, 204, 98, 0.86)";
    ctx.font = "11px IBM Plex Mono, Consolas, monospace";
    ctx.fillText("APPROACH CORRIDOR", 18, 24);
    ctx.fillText("TERRESTRIAL GRAVITATIONAL PRIMARY", earthX - 116, earthY + 72);
    ctx.restore();
  }

  function animate(timestamp) {
    updateCountdown();
    drawApproach(timestamp);
    state.animationHandle = requestAnimationFrame(animate);
  }

  async function initialize() {
    el.acquisitionOverlay.classList.add("active");
    setText(el.overlayStatus, "NEOWS SOLID-BODY BUS PENDING");
    setText(el.feedStatus, "NEOWS BUS: COLD");
    setText(el.eventStatus, "PROXIMITY EVENT: UNRESOLVED");
    setText(el.recurrenceStatus, "RECURRENCE MODEL: PENDING");
    try {
      paintDataset(await loadNeoFeed());
    } catch (error) {
      console.warn(error);
      paintDataset(sampleData());
    }
    window.setTimeout(() => {
      el.acquisitionOverlay.classList.remove("active");
    }, 450);
  }

  el.refreshButton.addEventListener("click", initialize);
  window.addEventListener("resize", () => drawApproach(performance.now()));
  state.animationHandle = requestAnimationFrame(animate);
  initialize();
})();
