#!/usr/bin/env python3
"""Perfil personal de Fuelboard — informe HTML autocontenido a partir de un export.

Uso:
    python3 -I analysis/perfil/generar.py fuelboard-export-AAAA-MM-DD.json

Salida: analysis/perfil/out/perfil-AAAA-MM-DD.html (+ .summary.json para comparar
con el siguiente perfil). Solo lee el export: no toca la base de datos.

Reglas que respeta (CLAUDE.md): la báscula manda sobre el gasto; cada fuente se
compara consigo misma (MED vs MED; la % grasa de la Xiaomi no se usa); macros sin
decimales; el informe informa, el nutricionista decide.
"""
from __future__ import annotations

import collections
import glob
import html
import json
import math
import os
import sys
from datetime import date, timedelta

# ───────────────────────── configuración editable ─────────────────────────
KCAL_PER_KG = 7700
HIGH_DAY_KCAL = 3000  # «día alto» ≈ mantenimiento + ~700
MAINT_WINDOW_DAYS = 84  # ventana principal para estimar mantenimiento
# Eventos que no son fase en la app. Se añaden a los detectados por fase/notas.
EXTRA_EVENTS = [
    {"name": "Navidad 2026", "start": "2026-12-20", "end": "2027-01-07"},
]
NOTE_EVENT_WORDS = {"esqu": "Esquí", "cumple": "Cumpleaños", "boda": "Boda", "viaje": "Viaje"}
SEV = {"ninguna": 0, "leve": 1, "moderada": 2, "alta": 3, "fuerte": 3, "severa": 3}
SEV_LABEL = ["Ninguna", "Leve", "Moderada", "Alta"]
SLEEP_PARTIAL_H = 3.5  # por debajo: casi seguro noche capturada a medias (reloj sin batería/quitado)
MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"]


# ───────────────────────── utilidades ─────────────────────────
def d(s: str) -> date:
    return date.fromisoformat(s)


def fdate(s: str, year: bool = False) -> str:
    x = d(s)
    return f"{x.day} {MESES[x.month - 1]}" + (f" {x.year}" if year else "")


def num(v: float | None, dec: int = 0, sign: bool = False) -> str:
    """Formato español: 2.350 · 0,15 · signo menos tipográfico."""
    if v is None or (isinstance(v, float) and math.isnan(v)):
        return "—"
    r = round(v, dec)
    s = f"{abs(r):,.{dec}f}".replace(",", "X").replace(".", ",").replace("X", ".")
    if r < 0:
        return "−" + s
    return ("+" + s) if sign and r > 0 else s


def madrid_day(iso: str) -> str:
    from datetime import datetime
    from zoneinfo import ZoneInfo
    if not iso:
        return date.today().isoformat()
    t = datetime.fromisoformat(iso.replace("Z", "+00:00"))
    return t.astimezone(ZoneInfo("Europe/Madrid")).date().isoformat()


def mean(v):
    v = [x for x in v if x is not None]
    return sum(v) / len(v) if v else None


def esc(s) -> str:
    return html.escape(str(s), quote=True)


def linreg(pts):
    """pts: [(x, y)] → (slope, intercept, se_slope)."""
    n = len(pts)
    if n < 3:
        return None
    mx = sum(p[0] for p in pts) / n
    my = sum(p[1] for p in pts) / n
    sxx = sum((p[0] - mx) ** 2 for p in pts)
    if sxx == 0:
        return None
    slope = sum((p[0] - mx) * (p[1] - my) for p in pts) / sxx
    res = [p[1] - (my + slope * (p[0] - mx)) for p in pts]
    se = (sum(e * e for e in res) / (n - 2) / sxx) ** 0.5
    return slope, my - slope * mx, se


# ───────────────────────── carga ─────────────────────────
def load(path):
    raw = json.load(open(path))
    D = raw["data"]
    days = {x["date"]: x for x in D["days"]}
    hm = {x["date"]: x for x in D["healthMetrics"]}
    intake = {}
    for m in D["mealEntries"]:
        a = intake.setdefault(m["date"], [0.0, 0.0, 0.0, 0.0])
        a[0] += m["kcal"] or 0
        a[1] += m["prot"] or 0
        a[2] += m["carb"] or 0
        a[3] += m["fat"] or 0
    flex = collections.Counter(f["date"] for f in D["flexibleMeals"])
    flexmeals = collections.defaultdict(list)
    for f in D["flexibleMeals"]:
        flexmeals[f["date"]].append(f["meal"])
    slot = collections.defaultdict(lambda: [0.0, 0.0])  # (fecha, momento) → kcal, grasa
    for m in D["mealEntries"]:
        a = slot[(m["date"], m["meal"])]
        a[0] += m["kcal"] or 0
        a[1] += m["fat"] or 0
    bev = collections.defaultdict(list)
    for b in D["bloatEvents"]:
        bev[b["date"]].append(SEV.get(b["severity"], 0))
    diets = sorted(D["dietVersions"], key=lambda v: (v["effectiveFrom"], v["id"]))

    def diet_at(k):
        r = None
        for v in diets:
            if v["effectiveFrom"] <= k:
                r = v
        return r

    keys = sorted(set(days) | set(hm) | set(intake))
    # El análisis empieza cuando hay ingesta registrada (antes solo hay salud).
    first = min(intake) if intake else keys[0]
    last = keys[-1]
    rows = []
    x = d(first)
    while x <= d(last):
        k = x.isoformat()
        dy, h = days.get(k, {}), hm.get(k, {})
        bl = None
        if bev.get(k):
            bl = max(bev[k])
        elif dy.get("bloat"):
            bl = SEV.get(dy["bloat"])
        water = h.get("waterL") or dy.get("waterL")
        rows.append(
            dict(
                date=k,
                w=h.get("weight") or dy.get("weight"),
                kcal=intake[k][0] if k in intake else None,
                prot=intake[k][1] if k in intake else None,
                carb=intake[k][2] if k in intake else None,
                fat=intake[k][3] if k in intake else None,
                flexmeals=flexmeals.get(k, []),
                act=h.get("activeKcal"),
                snow=((h.get("extra") or {}).get("distance_downhill_snow_sports") or 0) > 0,
                carb_t=(diet_at(k) or {}).get("carbTarget") or 210,
                fat_t=(diet_at(k) or {}).get("fatTarget") or 55,
                prot_t=(diet_at(k) or {}).get("protTarget") or 110,
                phase=dy.get("phase"),
                notes=dy.get("notes") or "",
                sess=dy.get("sessionLabel") or "",
                bloat=bl,
                flex=flex.get(k, 0),
                sleep=h.get("sleepH") or None,
                steps=h.get("steps"),
                water=water,
                target=(diet_at(k) or {}).get("kcalTarget"),
            )
        )
        x += timedelta(1)
    # media móvil 7 días centrada hacia atrás (solo días con peso)
    for i, r in enumerate(rows):
        win = [rows[j]["w"] for j in range(max(0, i - 6), i + 1) if rows[j]["w"]]
        r["ma7"] = sum(win) / len(win) if len(win) >= 3 else None
    med = sorted(D["medMeasurements"], key=lambda m: m["date"])
    marks = {m["id"]: m for m in D["performanceMarks"]}
    entries = collections.defaultdict(list)
    for e in D["markEntries"]:
        entries[e["markId"]].append(e)
    repeated = []
    for mid, es in entries.items():
        if len(es) >= 2 and mid in marks:
            es = sorted(es, key=lambda e: e["recordedOn"])
            repeated.append((marks[mid], es))
    return dict(
        exported=madrid_day(raw.get("exportedAt", "")),
        rows=rows,
        med=med,
        diets=diets,
        repeated=repeated,
        n_meals=len(D["mealEntries"]),
        slots=dict(slot),
        flexset={(f["date"], f["meal"]) for f in D["flexibleMeals"]},
    )


# ───────────────────────── análisis ─────────────────────────
def maintenance(rows, a, b):
    rs = [r for r in rows if a <= r["date"] <= b]
    pts = [(d(r["date"]).toordinal(), r["w"]) for r in rs if r["w"]]
    kc = [r["kcal"] for r in rs if r["kcal"]]
    lr = linreg(pts)
    if not lr or not kc:
        return None
    slope, _, se = lr
    mi = sum(kc) / len(kc)
    return dict(
        a=a, b=b, n_w=len(pts), n_k=len(kc), intake=mi,
        kg_week=slope * 7, kg_week_ci=2 * se * 7,
        tdee=mi - slope * KCAL_PER_KG,
        lo=mi - (slope + 2 * se) * KCAL_PER_KG,
        hi=mi - (slope - 2 * se) * KCAL_PER_KG,
    )


def weekly(rows):
    wk = collections.OrderedDict()
    for r in rows:
        y, w, _ = d(r["date"]).isocalendar()
        wk.setdefault((y, w), []).append(r)
    out = []
    for (y, w), rs in wk.items():
        out.append(dict(
            start=rs[0]["date"], n=len(rs),
            kcal=mean([r["kcal"] for r in rs]), prot=mean([r["prot"] for r in rs if r["kcal"]]),
            w=mean([r["w"] for r in rs]), sleep=mean([r["sleep"] for r in rs]),
            target=rs[-1]["target"], special=any(r["phase"] for r in rs),
        ))
    return out


def baseline(rows, i, n=5):
    v = [rows[j]["w"] for j in range(max(0, i - n), i) if rows[j]["w"]]
    return sum(v) / len(v) if len(v) >= 2 else None


def high_days(rows):
    idx = []
    agg = collections.defaultdict(list)
    for i, r in enumerate(rows):
        if not (r["kcal"] and r["kcal"] >= HIGH_DAY_KCAL):
            continue
        b = baseline(rows, i)
        if b is None:
            continue
        seq = []
        for k in range(1, 6):
            j = i + k
            if j < len(rows) and rows[j]["w"]:
                seq.append(rows[j]["w"] - b)
                agg[k].append(rows[j]["w"] - b)
            else:
                seq.append(None)
        idx.append(dict(date=r["date"], kcal=r["kcal"], seq=seq, phase=r["phase"], notes=r["notes"]))
    after = []
    pos = {x["date"] for x in idx}
    allk = [r["kcal"] for r in rows if r["kcal"]]
    for i, r in enumerate(rows):
        if r["date"] in pos:
            for k in (1, 2):
                if i + k < len(rows) and rows[i + k]["kcal"] and rows[i + k]["date"] not in pos:
                    after.append(rows[i + k]["kcal"])
    return dict(
        days=idx,
        mean_by_day={k: (sum(v) / len(v), len(v)) for k, v in sorted(agg.items())},
        mean_kcal=mean([x["kcal"] for x in idx]),
        kcal_after=mean(after), kcal_all=mean(allk),
    )


def events(rows):
    evs = []
    # 1) bloques de fase (carga/competición/recuperación) separados ≤2 días
    cur = None
    for r in rows:
        if r["phase"]:
            if cur and (d(r["date"]) - d(cur["end"])).days <= 2:
                cur["end"] = r["date"]
                cur["phases"].add(r["phase"])
            else:
                cur = {"start": r["date"], "end": r["date"], "phases": {r["phase"]}, "kind": "fase"}
                evs.append(cur)
    for e in evs:
        e["name"] = "Competición" if "competicion" in e["phases"] else "Fase especial"
    # 1b) días de esquí según Apple Health (distancia en deportes de nieve), agrupados
    cur = None
    for r in rows:
        if r.get("snow"):
            if cur and (d(r["date"]) - d(cur["end"])).days <= 1:
                cur["end"] = r["date"]
            else:
                cur = {"start": r["date"], "end": r["date"], "name": "Esquí", "kind": "salud"}
                evs.append(cur)
    # 2) notas con palabras clave (esquí, cumpleaños…) que no caen en un bloque
    covered = set()
    for e in evs:
        x = d(e["start"])
        while x <= d(e["end"]):
            covered.add(x.isoformat())
            x += timedelta(1)
    for r in rows:
        n = r["notes"].lower()
        for k, label in NOTE_EVENT_WORDS.items():
            if k in n and r["date"] not in covered:
                evs.append({"start": r["date"], "end": r["date"], "name": label, "kind": "nota"})
                covered.add(r["date"])
                break
    # 3) eventos configurados (Navidad…)
    for e in EXTRA_EVENTS:
        evs.append({"start": e["start"], "end": e["end"], "name": e["name"], "kind": "config"})
    idx = {r["date"]: i for i, r in enumerate(rows)}
    out = []
    for e in sorted(evs, key=lambda e: e["start"]):
        if e["start"] not in idx:
            continue  # todavía no ha pasado (p. ej. Navidad antes de vivirla)
        i0 = idx[e["start"]]
        i1 = idx.get(e["end"], len(rows) - 1)
        b = baseline(rows, i0)
        if b is None:
            continue
        curve = []
        for k in range(-3, (i1 - i0) + 9):
            j = i0 + k
            if 0 <= j < len(rows):
                curve.append((k, rows[j]["w"] - b if rows[j]["w"] else None))
        post = [(k, v) for k, v in curve if v is not None and k >= 0]
        peak = max(post, key=lambda p: p[1]) if post else None
        back = None
        if peak:
            for k, v in curve:
                if v is not None and k > peak[0] and v <= 0.3:
                    back = k - (i1 - i0)
                    break
        kc = mean([rows[j]["kcal"] for j in range(i0, i1 + 1)])
        complete = i1 + 8 < len(rows)
        out.append(dict(**{k: v for k, v in e.items() if k != "phases"}, base=b, curve=curve,
                        peak=peak, back=back, kcal=kc, length=i1 - i0 + 1, complete=complete))
    return out


def composition(med):
    out = []
    for m in med:
        w, f, mu = m["weightKg"], m["fatKg"], m["muscleKg"]
        out.append(dict(date=m["date"], w=w, fat=f, mus=mu, pct=100 * f / w if w else None))
    return out


def habits(rows, since_days=None):
    rs = rows
    sl_all = [r["sleep"] for r in rs if r["sleep"]]
    sl = [x for x in sl_all if x >= SLEEP_PARTIAL_H]
    by = collections.defaultdict(list)
    for i, r in enumerate(rs):
        if r["bloat"] is None:
            continue
        prev = rs[i - 1] if i else {}
        slp = r["sleep"] if r["sleep"] and r["sleep"] >= SLEEP_PARTIAL_H else None
        by[r["bloat"]].append(dict(kprev=prev.get("kcal"), sleep=slp, kcal=r["kcal"]))
    bloat_rows = []
    for s in sorted(by):
        g = by[s]
        bloat_rows.append(dict(
            sev=s, n=len(g),
            kprev=mean([x["kprev"] for x in g]),
            sleep=mean([x["sleep"] for x in g]), n_sleep=sum(1 for x in g if x["sleep"]),
        ))
    last_bloat = max((r["date"] for r in rs if r["bloat"] is not None), default=None)
    water = [r for r in rs if r["water"]]
    return dict(
        sleep_mean=mean(sl), sleep_n=len(sl_all), sleep_partial=len(sl_all) - len(sl), sleep_total=len(rs),
        sleep_7=sum(1 for x in sl if x >= 7) / len(sl) if sl else None,
        bloat=bloat_rows, last_bloat=last_bloat,
        bloat_n=sum(b["n"] for b in bloat_rows), water_n=len(water),
        water_last=max((r["date"] for r in water), default=None),
    )


# ───────────────────────── análisis v2: tu semana, presupuesto, patrones ─────────────────────────
DOW = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"]
MEAL_ORDER = ["almuerzo", "comida", "merienda", "cena"]
MEAL_LABEL = {"almuerzo": "Almuerzo", "comida": "Comida", "merienda": "Merienda", "cena": "Cena", "desayuno": "Desayuno"}
DAY_TYPES = [("pauta", "Pauta"), ("saltada", "Saltada sin marcar"), ("flexible", "Flexible"), ("fase", "Fase especial")]
SKIP_MARGIN = 150  # kcal sobre la pauta para considerar un día «saltado» sin marcar
MOVE_STEPS = 8000  # umbral de día «con movimiento» entre semana


def day_type(r):
    if r["phase"]:
        return "fase"
    if r["flexmeals"]:
        return "flexible"
    if r["kcal"] > (r["target"] or 2000) + SKIP_MARGIN:
        return "saltada"
    return "pauta"


def centered7(rows):
    for i, r in enumerate(rows):
        win = [rows[j]["w"] for j in range(max(0, i - 3), min(len(rows), i + 4)) if rows[j]["w"]]
        r["c7"] = sum(win) / len(win) if len(win) >= 4 else None


def week_analysis(rows):
    R = [r for r in rows if r["kcal"]]
    for r in R:
        r["type"] = day_type(r)
    n = len(R)
    exc_total = sum(r["kcal"] - r["target"] for r in R if r["kcal"] > r["target"]) or 1
    types = []
    for key, label in DAY_TYPES:
        g = [r for r in R if r["type"] == key]
        over = sum(max(0, r["kcal"] - r["target"]) for r in g)
        types.append(dict(key=key, label=label, n=len(g), pct=len(g) / n if n else 0,
                          kcal=mean([r["kcal"] for r in g]), prot=mean([r["prot"] for r in g]),
                          dev=mean([r["kcal"] - r["target"] for r in g]), over_share=over / exc_total))
    centered7(rows)
    dow = []
    for k in range(7):
        g = [r for r in R if d(r["date"]).weekday() == k]
        c = collections.Counter(r["type"] for r in g)
        dev = [r["w"] - r["c7"] for r in rows if r["w"] and r.get("c7") and d(r["date"]).weekday() == k]
        dow.append(dict(k=k, n=len(g), kcal=mean([r["kcal"] for r in g]),
                        off=(c["flexible"] + c["saltada"] + c["fase"]) / len(g) if g else 0,
                        flex=c["flexible"] / len(g) if g else 0,
                        steps=mean([r["steps"] for r in g]), wdev=mean(dev), n_w=len(dev)))
    wk = [r for r in R if d(r["date"]).weekday() < 5]
    we = [r for r in R if d(r["date"]).weekday() >= 5]
    # movimiento entre semana (oficina u otros): días con muchos/pocos pasos
    hi = [r for r in wk if r["steps"] and r["steps"] >= MOVE_STEPS]
    lo = [r for r in wk if r["steps"] and r["steps"] < MOVE_STEPS]
    move = dict(n_hi=len(hi), n_lo=len(lo), steps_hi=mean([r["steps"] for r in hi]), steps_lo=mean([r["steps"] for r in lo]),
                act_hi=mean([r["act"] for r in hi]), act_lo=mean([r["act"] for r in lo]),
                kcal_hi=mean([r["kcal"] for r in hi]), kcal_lo=mean([r["kcal"] for r in lo]),
                off_hi=sum(1 for r in hi if r["type"] != "pauta") / len(hi) if hi else None,
                off_lo=sum(1 for r in lo if r["type"] != "pauta") / len(lo) if lo else None)
    # entre semana fuera de pauta: ¿qué lo acompaña?
    wk_off = [r for r in wk if r["type"] in ("flexible", "saltada")]
    wk_on = [r for r in wk if r["type"] == "pauta"]
    ok_sleep = lambda r: r["sleep"] if r["sleep"] and r["sleep"] >= SLEEP_PARTIAL_H else None
    triggers = dict(
        n=len(wk_off),
        days=collections.Counter(DOW[d(r["date"]).weekday()] for r in wk_off).most_common(),
        meals=collections.Counter(m for r in wk_off for m in r["flexmeals"]).most_common(),
        sleep_off=mean([ok_sleep(r) for r in wk_off]), sleep_on=mean([ok_sleep(r) for r in wk_on]),
        steps_off=mean([r["steps"] for r in wk_off]), steps_on=mean([r["steps"] for r in wk_on]),
    )
    return dict(types=types, dow=dow, n=n, kcal_wk=mean([r["kcal"] for r in wk]), kcal_we=mean([r["kcal"] for r in we]),
                steps_wk=mean([r["steps"] for r in wk]), steps_we=mean([r["steps"] for r in we]),
                move=move, triggers=triggers, mean_all=mean([r["kcal"] for r in R]))


def flex_meals(model, rows):
    """Tamaño de la comida flexible frente a la misma comida en un día de pauta."""
    slots, flexset = model["slots"], model["flexset"]
    first = rows[0]["date"]
    pauta_days = {r["date"] for r in rows if r.get("type") == "pauta"}
    out = []
    for meal in MEAL_ORDER:
        normal = [v[0] for (dt, m), v in slots.items() if m == meal and dt in pauta_days]
        flex = [(v[0], v[1]) for (dt, m), v in slots.items() if m == meal and (dt, m) in flexset and dt >= first]
        if not flex or not normal:
            continue
        med = sorted(normal)[len(normal) // 2]
        fk = mean([f[0] for f in flex])
        out.append(dict(meal=meal, normal=med, flex=fk, extra=fk - med, n=len(flex),
                        fat_pct=mean([9 * f[1] / f[0] for f in flex if f[0]])))
    n_flex = sum(o["n"] for o in out)
    avg_extra = sum(o["extra"] * o["n"] for o in out) / n_flex if n_flex else None
    weeks = max(1, len(rows) / 7)
    return dict(meals=out, avg_extra=avg_extra, per_week=n_flex / weeks, n=n_flex)


def scenarios(wa, mt, fm):
    if not mt:
        return None
    pauta = next(t for t in wa["types"] if t["key"] == "pauta")["kcal"]
    tdee = mt["tdee"]
    real = mt["intake"]
    kg = lambda k: (k - tdee) * 7 / KCAL_PER_KG
    budget_week = (tdee - pauta) * 7  # kcal por semana por encima de los días de pauta que puedes gastar y mantener
    meals_maint = budget_week / fm["avg_extra"] if fm["avg_extra"] else None
    return dict(
        pauta=pauta, real=real, tdee=tdee,
        kg_pauta=kg(pauta), kg_real=kg(real),
        budget_week=budget_week, meals_maint=meals_maint, meals_now=fm["per_week"],
        extra_now_week=(real - pauta) * 7,
    )


def excess_quality(rows):
    """Días con ≥400 kcal sobre la pauta: ¿el exceso fue de hidratos o de grasa? ¿cambia la báscula?"""
    out = []
    for i, r in enumerate(rows):
        if not r["kcal"] or r["kcal"] - r["target"] < 400:
            continue
        b = baseline(rows, i)
        if b is None:
            continue
        exc = (r["carb"] - r["carb_t"]) * 4
        exf = (r["fat"] - r["fat_t"]) * 9

        def at(ks):
            v = [rows[i + k]["w"] - b for k in ks if i + k < len(rows) and rows[i + k]["w"]]
            return mean(v)
        out.append(dict(date=r["date"], ex=r["kcal"] - r["target"], kind="hidratos" if exc >= exf else "grasa",
                        early=at([1, 2]), late=at([4, 5, 6])))
    res = {}
    for k in ("hidratos", "grasa"):
        g = [x for x in out if x["kind"] == k]
        res[k] = dict(n=len(g), ex=mean([x["ex"] for x in g]), early=mean([x["early"] for x in g]),
                      late=mean([x["late"] for x in g]))
    return res


def event_details(rows, evs):
    idx = {r["date"]: i for i, r in enumerate(rows)}
    out = []
    for e in evs:
        if e["start"] not in idx:
            continue
        i0 = idx[e["start"]]
        i1 = idx.get(e["end"], len(rows) - 1)
        # incluir los 2 días siguientes: ahí se ve si compensaste con actividad o comida
        g = [rows[j] for j in range(i0, min(len(rows), i1 + 3)) if rows[j]["kcal"]]
        core = [rows[j] for j in range(i0, i1 + 1) if rows[j]["kcal"]]
        if not core:
            continue
        prev_act = [rows[j]["act"] for j in range(max(0, i0 - 28), i0) if rows[j]["act"]]
        act_base = sorted(prev_act)[len(prev_act) // 2] if prev_act else None
        kc = sum(r["kcal"] for r in core)
        excess_win = sum(r["kcal"] - r["target"] for r in g)
        extra_act = sum((r["act"] - act_base) for r in g if r["act"] and act_base) if act_base else None
        # concentración: ¿qué parte del exceso del evento fue una sola comida?
        out.append(dict(
            name=e["name"], start=e["start"], end=e["end"], days=len(core),
            kcal=kc / len(core), excess=sum(r["kcal"] - r["target"] for r in core),
            excess_win=excess_win, extra_act=extra_act,
            carb_pct=100 * sum(r["carb"] * 4 for r in core) / kc, fat_pct=100 * sum(r["fat"] * 9 for r in core) / kc,
            prot=mean([r["prot"] for r in core]), prot_t=core[-1]["prot_t"],
            peak=e["peak"][1] if e.get("peak") else None, back=e.get("back"), complete=e.get("complete"),
        ))
    return out


def insights(model, wa, fm, sc, eq, hd, evd, hab, rows):
    """Hallazgos automáticos: solo se muestran si el dato los sostiene."""
    out = []

    def add(title, body, n, kind="info"):
        out.append(dict(title=title, body=body, n=n, kind=kind))
    types = {t["key"]: t for t in wa["types"]}
    fl, pa = types["flexible"], types["pauta"]
    if fl["over_share"] >= 0.5 and fl["n"] >= 8:
        add(f"Los días flexibles explican el {num(100 * fl['over_share'])} % de lo que te pasas",
            f"Son {num(100 * fl['pct'])} % de tus días ({fl['n']}), con {num(fl['kcal'])} kcal de media. "
            f"Los días saltados sin marcar son pocos ({types['saltada']['n']}) y moderados ({num(types['saltada']['kcal'])} kcal).", fl["n"])
    if pa["dev"] is not None and pa["dev"] < -20 and pa["n"] >= 20:
        add(f"Cuando sigues la pauta, comes {num(-pa['dev'])} kcal por debajo",
            f"Tus {pa['n']} días de pauta salen a {num(pa['kcal'])} kcal de media. La pauta la cumples de verdad; "
            f"el margen está en cómo gestionas los flexibles.", pa["n"], "good")
    if wa["kcal_we"] and wa["kcal_wk"] and wa["kcal_we"] - wa["kcal_wk"] >= 300:
        add(f"Tu semana tiene dos mitades: {num(wa['kcal_wk'])} entre semana, {num(wa['kcal_we'])} el fin de semana",
            "El déficit se hace de lunes a viernes y el fin de semana se come buena parte. "
            f"El fin de semana también caminas más ({num(wa['steps_we'])} pasos frente a {num(wa['steps_wk'])}).", wa["n"])
    mon = wa["dow"][0]["wdev"]
    thu = wa["dow"][3]["wdev"]
    if mon is not None and thu is not None and mon - thu >= 0.4:
        lowest = min((x for x in wa["dow"] if x["wdev"] is not None), key=lambda x: x["wdev"])
        add(f"El lunes pesas {num(mon - thu, 1)} kg más que el jueves sin haber cambiado nada",
            f"Lunes {num(mon, 1, sign=True)} kg y {DOW[lowest['k']].lower()} {num(lowest['wdev'], 1, sign=True)} kg frente a tu tendencia. "
            "Es el fin de semana en forma de agua. Para juzgar cómo vas, el pesaje más fiable es el de mitad de semana.",
            sum(x["n_w"] for x in wa["dow"]))
    if fm["avg_extra"]:
        big = max(fm["meals"], key=lambda m: m["extra"] * m["n"])
        add(f"Una comida flexible son ~{num(round(fm['avg_extra'], -1))} kcal de más",
            f"Haces ~{num(fm['per_week'], 1)} por semana. La que más pesa es la {MEAL_LABEL[big['meal']].lower()} "
            f"({big['n']} veces, {num(big['flex'])} kcal frente a {num(big['normal'])} en un día de pauta).", fm["n"])
    if sc and sc["meals_maint"]:
        eq_now = sc["extra_now_week"] / fm["avg_extra"]
        add(f"Para mantener, tu margen es de ~{num(sc['meals_maint'])} comidas flexibles por semana",
            f"Ahora gastas el equivalente a ~{num(eq_now, 1)} ({num(sc['meals_now'], 1)} marcadas, más días saltados y fases). Con los demás días de pauta, {num(round(sc['budget_week'], -2))} kcal extra a la semana "
            f"te dejan en tu mantenimiento ({num(round(sc['tdee'], -1))}).", fm["n"], "good")
    h, g = eq.get("hidratos"), eq.get("grasa")
    if h and g and h["n"] >= 6 and g["n"] >= 6 and h["late"] is not None and g["late"] is not None:
        same = abs((h["early"] or 0) - (g["early"] or 0)) < 0.2 and abs(h["late"] - g["late"]) < 0.2
        if same:
            add("En la báscula, el exceso de hidratos y el de grasa se comportan igual",
                f"Con ~{num(round(mean([h['ex'], g['ex']]), -1))} kcal de más, en los días 1–2 subes {num(h['early'], 1, sign=True)} (hidratos) y {num(g['early'], 1, sign=True)} kg (grasa), "
                f"y en los días 4–6 estás por debajo en ambos casos. Lo que importa es cuánto te pasas, no con qué.", h["n"] + g["n"])
        else:
            worse = "hidratos" if (h["late"] or 0) > (g["late"] or 0) else "grasa"
            add(f"Los excesos de {worse} dejan más huella en la báscula",
                f"Días 4–6: hidratos {num(h['late'], 1, sign=True)} kg, grasa {num(g['late'], 1, sign=True)} kg.", h["n"] + g["n"])
    t = wa["triggers"]
    if t["n"] >= 8:
        days = ", ".join(f"{dd} ({c})" for dd, c in t["days"][:2])
        meal = MEAL_LABEL.get(t["meals"][0][0], t["meals"][0][0]).lower() if t["meals"] else "—"
        sleep_same = t["sleep_off"] and t["sleep_on"] and abs(t["sleep_off"] - t["sleep_on"]) < 0.4
        add("Entre semana, cuando sales de la pauta es en la cena y a final de semana",
            f"{t['n']} días: sobre todo {days}; la comida más habitual es la {meal}. "
            + ("No tiene que ver con dormir mal (" + num(t['sleep_off'], 1) + " h frente a " + num(t['sleep_on'], 1) + " h). " if sleep_same else "")
            + f"Esos días te mueves más ({num(t['steps_off'])} pasos frente a {num(t['steps_on'])}): parecen días fuera de casa o con plan.", t["n"])
    mv = wa["move"]
    if mv["n_hi"] >= 8 and mv["n_lo"] >= 8 and mv["act_hi"] and mv["act_lo"]:
        add(f"Moverte entre semana vale ~{num(round(mv['act_hi'] - mv['act_lo'], -1))} kcal al día",
            f"Los días con {num(MOVE_STEPS)} pasos o más ({mv['n_hi']} días, oficina u otros) el reloj marca {num(mv['act_hi'])} kcal activas, "
            f"frente a {num(mv['act_lo'])} los días tranquilos. Es la diferencia entre un día de pauta y uno flexible suave.", mv["n_hi"] + mv["n_lo"])
    if pa["prot"] and fl["prot"] and abs(pa["prot"] - fl["prot"]) < 10:
        add("La proteína aguanta también los días flexibles",
            f"{num(fl['prot'])} g en flexibles frente a {num(pa['prot'])} g en días de pauta. El exceso viene de hidratos y grasa, no a costa de la proteína.",
            fl["n"], "good")
    # mejor evento: el pico más bajo por kcal de exceso entre eventos con exceso real
    cand = [e for e in evd if e["peak"] is not None and e["excess"] >= 800]
    if len(cand) >= 3:
        net = lambda e: e["excess_win"] - (e["extra_act"] or 0)
        best = min(cand, key=net)
        others = [e for e in cand if e is not best]
        why = []
        if best["extra_act"] and best["extra_act"] > 600:
            why.append(f"gastaste ~{num(round(best['extra_act'], -2))} kcal activas más de lo normal entre el evento y los dos días siguientes")
        if best["prot"] and best["prot"] > mean([o["prot"] for o in others]) + 15:
            why.append(f"mantuviste la proteína alta ({num(best['prot'])} g)")
        if best["excess_win"] < best["excess"] + 200:
            why.append("los días de después volviste a la pauta")
        add(f"Tu evento mejor gestionado: {best['name'].lower()} ({fdate(best['start'])})",
            f"{num(best['excess'])} kcal de exceso y la báscula " + ("ni se movió" if best["peak"] < 0.2 else f"solo subió {num(best['peak'], 1, sign=True)} kg")
            + f"; contando la actividad, el balance neto quedó en {num(round(net(best), -2), 0, sign=True)} kcal. "
            + ("Qué lo hizo distinto: " + "; ".join(why) + "." if why else ""), len(cand), "good")
    if hab.get("sleep_partial", 0) >= 5:
        add(f"{hab['sleep_partial']} noches registradas a medias",
            f"Noches de menos de {num(SLEEP_PARTIAL_H, 1)} h que casi seguro son el reloj sin batería o quitado. Están fuera de la media de sueño; "
            "cargar el reloj antes de dormir las elimina.", hab["sleep_partial"])
    acts = [(r["date"], r["act"], r["steps"]) for r in rows if r["act"] and r["steps"]]
    if len(acts) >= 56:
        a0, a1 = mean([a[1] for a in acts[:28]]), mean([a[1] for a in acts[-28:]])
        s0, s1 = mean([a[2] for a in acts[:28]]), mean([a[2] for a in acts[-28:]])
        if a1 < a0 * 0.75 and abs(s1 - s0) / s0 < 0.2:
            add(f"Las kcal activas del reloj han bajado un {num(100 * (1 - a1 / a0))} % con los mismos pasos",
                f"{num(a0)} → {num(a1)} kcal activas de media, mientras los pasos pasan de {num(s0)} a {num(s1)}. Puede ser menos intensidad en el entreno o un cambio en cómo estima el reloj. "
                "Por eso la cifra que manda es la báscula.", len(acts))
    return out


# ───────────────────────── gráficos SVG ─────────────────────────
class Chart:
    """Mini-motor SVG: escalas lineales, ejes recesivos, marcas con data-tip."""

    def __init__(self, w=720, h=260, ml=44, mr=16, mt=14, mb=28):
        self.w, self.h, self.ml, self.mr, self.mt, self.mb = w, h, ml, mr, mt, mb
        self.parts = []

    def scales(self, x0, x1, y0, y1):
        self.x0, self.x1, self.y0, self.y1 = x0, x1, y0, y1

    def X(self, v):
        return self.ml + (v - self.x0) / ((self.x1 - self.x0) or 1) * (self.w - self.ml - self.mr)

    def Y(self, v):
        return self.mt + (1 - (v - self.y0) / ((self.y1 - self.y0) or 1)) * (self.h - self.mt - self.mb)

    def add(self, s):
        self.parts.append(s)

    def yaxis(self, ticks, fmt=lambda v: num(v)):
        for t in ticks:
            y = self.Y(t)
            self.add(f'<line class="grid" x1="{self.ml}" x2="{self.w - self.mr}" y1="{y:.1f}" y2="{y:.1f}"/>')
            self.add(f'<text class="tick" x="{self.ml - 6}" y="{y + 3.5:.1f}" text-anchor="end">{esc(fmt(t))}</text>')

    def xlabels(self, items):
        for v, lab in items:
            parts = str(lab).split("|")
            y0 = self.h - 8 - 14 * (len(parts) - 1)
            spans = "".join(f'<tspan x="{self.X(v):.1f}" dy="{0 if i == 0 else 14}">{esc(t)}</tspan>' for i, t in enumerate(parts))
            self.add(f'<text class="tick" x="{self.X(v):.1f}" y="{y0}" text-anchor="middle">{spans}</text>')

    def svg(self, label):
        fs = 11 if self.w >= 600 else 13.5
        return (f'<svg class="chart" viewBox="0 0 {self.w} {self.h}" style="--tick:{fs}px" role="img" aria-label="{esc(label)}">'
                + "".join(self.parts) + "</svg>")


def nice_ticks(lo, hi, n=4):
    span = hi - lo
    if span <= 0:
        return [lo]
    raw = span / n
    mag = 10 ** math.floor(math.log10(raw))
    step = min((m * mag for m in (1, 2, 2.5, 5, 10) if m * mag >= raw), default=mag * 10)
    t = math.ceil(lo / step) * step
    out = []
    while t <= hi + 1e-9:
        out.append(round(t, 6))
        t += step
    return out


def month_labels(rows, ch):
    """Etiqueta el día 1 de cada mes (y el inicio si cae a principios de mes)."""
    items = []
    for i, r in enumerate(rows):
        x = d(r["date"])
        if x.day == 1 or (i == 0 and x.day <= 10):
            items.append((i, MESES[x.month - 1]))
    ch.xlabels(items)


def chart_weight(rows, evs, med):
    ws = [r["w"] for r in rows if r["w"]]
    lo, hi = math.floor(min(ws) - 0.5), math.ceil(max(ws) + 0.5)
    ch = Chart(h=280, mt=26)
    n = len(rows)
    ch.scales(0, n - 1, lo, hi)
    idx = {r["date"]: i for i, r in enumerate(rows)}
    for e in evs:
        if e["start"] in idx:
            a = idx[e["start"]]
            b = idx.get(e["end"], n - 1)
            x0, x1 = ch.X(a - 0.5), ch.X(b + 0.5)
            ch.add(f'<rect class="band" x="{x0:.1f}" y="{ch.mt}" width="{max(x1 - x0, 3):.1f}" '
                   f'height="{ch.h - ch.mt - ch.mb}" data-tip="{esc(e["name"])} · {fdate(e["start"])}"/>')
    ch.yaxis(nice_ticks(lo, hi, 4), lambda v: num(v))
    month_labels(rows, ch)
    for i, r in enumerate(rows):
        if r["w"]:
            ch.add(f'<circle class="dot-faint" cx="{ch.X(i):.1f}" cy="{ch.Y(r["w"]):.1f}" r="2.2"/>')
    pts, path = [], []
    for i, r in enumerate(rows):
        if r["ma7"]:
            pts.append(f'{ch.X(i):.1f},{ch.Y(r["ma7"]):.1f}')
        elif pts:
            path.append(pts)
            pts = []
    if pts:
        path.append(pts)
    for p in path:
        ch.add(f'<polyline class="line s1" points="{" ".join(p)}"/>')
    # MED: solo marca temporal (otra báscula → no se dibuja en el eje de la tuya, principio 5)
    for m in med:
        if m["date"] in idx:
            x = ch.X(idx[m["date"]])
            ch.add(f'<line class="med-tick" x1="{x:.1f}" x2="{x:.1f}" y1="{ch.mt}" y2="{ch.mt + 10}"/>')
            ch.add(f'<text class="med-lab" x="{x:.1f}" y="{ch.mt - 3}" text-anchor="middle" '
                   f'data-tip="MED del {esc(fdate(m["date"]))}">MED</text>')
    # capa de hover: una franja por día
    step = (ch.w - ch.ml - ch.mr) / max(n - 1, 1)
    for i, r in enumerate(rows):
        tip = f'{fdate(r["date"])} · báscula {num(r["w"], 1)} kg · media 7 d {num(r["ma7"], 1)} kg'
        if r["kcal"]:
            tip += f' · {num(r["kcal"])} kcal'
        ch.add(f'<rect class="hit" x="{ch.X(i) - step / 2:.1f}" y="{ch.mt}" width="{step:.1f}" '
               f'height="{ch.h - ch.mt - ch.mb}" data-tip="{esc(tip)}"/>')
    return ch.svg("Peso diario y media de 7 días")


def chart_weekly(weeks, mt):
    ks = [w["kcal"] for w in weeks if w["kcal"]]
    lo = 1400
    hi = max(max(ks), mt["hi"] if mt else 0) + 150
    ch = Chart(h=250)
    n = len(weeks)
    ch.scales(-0.5, n - 0.5, lo, hi)
    ch.yaxis(nice_ticks(lo, hi, 4), lambda v: num(v))
    if mt:
        y0, y1 = ch.Y(max(mt["hi"], mt["lo"])), ch.Y(min(mt["hi"], mt["lo"]))
        ch.add(f'<rect class="maint" x="{ch.ml}" y="{y0:.1f}" width="{ch.w - ch.ml - ch.mr}" height="{y1 - y0:.1f}"/>')
        ch.add(f'<text class="annot" x="{ch.w - ch.mr - 4}" y="{y0 - 5:.1f}" text-anchor="end">tu mantenimiento</text>')
    bw = (ch.w - ch.ml - ch.mr) / n - 2
    for i, w in enumerate(weeks):
        if not w["kcal"]:
            continue
        x = ch.X(i) - bw / 2
        y = ch.Y(w["kcal"])
        hgt = ch.Y(lo) - y
        cls = "bar s1" + (" special" if w["special"] else "")
        tip = f'Semana del {fdate(w["start"])} · {num(w["kcal"])} kcal/día · proteína {num(w["prot"])} g'
        if w["special"]:
            tip += " · incluye fase especial"
        ch.add(f'<path class="{cls}" d="{bar_path(x, y, bw, hgt)}" data-tip="{esc(tip)}"/>')
    # pauta (escalones)
    pts = []
    for i, w in enumerate(weeks):
        if w["target"]:
            pts += [f'{ch.X(i - 0.5):.1f},{ch.Y(w["target"]):.1f}', f'{ch.X(i + 0.5):.1f},{ch.Y(w["target"]):.1f}']
    if pts:
        ch.add(f'<polyline class="line target" points="{" ".join(pts)}"/>')
    labs = []
    for i, w in enumerate(weeks):
        x = d(w["start"])
        if i == 0 or x.day <= 7:
            labs.append((i, MESES[x.month - 1]))
    ch.xlabels(labs)
    return ch.svg("Ingesta media por semana frente a mantenimiento")


def bar_path(x, y, w, h, r=4):
    """Barra con extremo de dato redondeado (4px) y base recta."""
    if h <= 0:
        return ""
    r = min(r, w / 2, h)
    return (f"M{x:.1f},{y + h:.1f} L{x:.1f},{y + r:.1f} Q{x:.1f},{y:.1f} {x + r:.1f},{y:.1f} "
            f"L{x + w - r:.1f},{y:.1f} Q{x + w:.1f},{y:.1f} {x + w:.1f},{y + r:.1f} L{x + w:.1f},{y + h:.1f} Z")


def bar_path_down(x, y, w, h, r=4):
    r = min(r, w / 2, h)
    return (f"M{x:.1f},{y:.1f} L{x:.1f},{y + h - r:.1f} Q{x:.1f},{y + h:.1f} {x + r:.1f},{y + h:.1f} "
            f"L{x + w - r:.1f},{y + h:.1f} Q{x + w:.1f},{y + h:.1f} {x + w:.1f},{y + h - r:.1f} L{x + w:.1f},{y:.1f} Z")


def chart_high(hd):
    data = hd["mean_by_day"]
    vals = [v for v, _ in data.values()]
    m = max(1.0, max(abs(v) for v in vals) + 0.25)
    ch = Chart(w=520, h=230, ml=40)
    ch.scales(0.5, 5.5, -m, m)
    ch.yaxis([-1, -0.5, 0, 0.5, 1] if m <= 1.3 else nice_ticks(-m, m, 4), lambda v: num(v, 1, sign=v > 0) + " kg" if v else "0")
    z = ch.Y(0)
    ch.add(f'<line class="zero" x1="{ch.ml}" x2="{ch.w - ch.mr}" y1="{z:.1f}" y2="{z:.1f}"/>')
    bw = 46
    for k, (v, n) in data.items():
        x = ch.X(k) - bw / 2
        y = ch.Y(v)
        tip = f"Día +{k} · {num(v, 2, sign=True)} kg de media · {n} días con pesaje"
        if v >= 0:
            ch.add(f'<path class="bar up" d="{bar_path(x, y, bw, z - y)}" data-tip="{esc(tip)}"/>')
            ch.add(f'<text class="vlabel" x="{x + bw / 2:.1f}" y="{y - 6:.1f}" text-anchor="middle">{num(v, 1, sign=True)}</text>')
        else:
            ch.add(f'<path class="bar down" d="{bar_path_down(x, z, bw, y - z)}" data-tip="{esc(tip)}"/>')
            ch.add(f'<text class="vlabel" x="{x + bw / 2:.1f}" y="{y + 14:.1f}" text-anchor="middle">{num(v, 1)}</text>')
    ch.xlabels([(k, f"día +{k}") for k in data])
    return ch.svg("Cambio de peso medio tras un día alto")


def chart_event(e):
    pts = [(k, v) for k, v in e["curve"] if v is not None]
    ch = Chart(w=340, h=170, ml=38, mb=24, mt=12)
    ks = [k for k, _ in e["curve"]]
    vs = [v for _, v in pts] + [0]
    m = max(1.0, max(abs(v) for v in vs) + 0.3)
    ch.scales(min(ks), max(ks), -m if min(vs) < -0.3 else -0.6, m)
    x0, x1 = ch.X(-0.5), ch.X(e["length"] - 0.5)
    ch.add(f'<rect class="band" x="{x0:.1f}" y="{ch.mt}" width="{x1 - x0:.1f}" height="{ch.h - ch.mt - ch.mb}"/>')
    ch.yaxis([t for t in nice_ticks(ch.y0, ch.y1, 3)], lambda v: (num(v, 1, sign=v > 0) if v else "0"))
    z = ch.Y(0)
    ch.add(f'<line class="zero" x1="{ch.ml}" x2="{ch.w - ch.mr}" y1="{z:.1f}" y2="{z:.1f}"/>')
    seg = []
    for k, v in e["curve"]:
        if v is None:
            if len(seg) > 1:
                ch.add(f'<polyline class="line s1" points="{" ".join(seg)}"/>')
            seg = []
        else:
            seg.append(f"{ch.X(k):.1f},{ch.Y(v):.1f}")
    if len(seg) > 1:
        ch.add(f'<polyline class="line s1" points="{" ".join(seg)}"/>')
    start = d(e["start"])
    for k, v in pts:
        dd = (start + timedelta(k)).isoformat()
        ch.add(f'<circle class="dot s1" cx="{ch.X(k):.1f}" cy="{ch.Y(v):.1f}" r="4" '
               f'data-tip="{esc(fdate(dd))} · {num(v, 1, sign=True)} kg frente a antes"/>')
    ch.xlabels([(k, "inicio" if k == 0 else f"{k:+d}") for k in ks if k in (-3, 0) or (k > 0 and k % 4 == 0)])
    return ch.svg(f"Peso alrededor de {e['name']}")


def chart_med(comp, key, cls, label, unit="kg"):
    vs = [c[key] for c in comp]
    lo, hi = min(vs), max(vs)
    pad = max(0.4, (hi - lo) * 0.15)
    ch = Chart(w=350, h=200, ml=40, mt=16)
    ds = [d(c["date"]).toordinal() for c in comp]
    ch.scales(ds[0] - 8, ds[-1] + 8, lo - pad, hi + pad)
    ch.yaxis(nice_ticks(lo - pad, hi + pad, 3), lambda v: num(v, 0 if hi - lo > 4 else 1))
    ch.add(f'<polyline class="line {cls}" points="{" ".join(f"{ch.X(x):.1f},{ch.Y(v):.1f}" for x, v in zip(ds, vs))}"/>')
    for x, c in zip(ds, comp):
        ch.add(f'<circle class="dot {cls}" cx="{ch.X(x):.1f}" cy="{ch.Y(c[key]):.1f}" r="4.5" '
               f'data-tip="{esc(fdate(c["date"], True))} · {label} {num(c[key], 1)} {unit}"/>')
    first, last = comp[0], comp[-1]
    ch.add(f'<text class="vlabel" x="{ch.X(ds[-1]):.1f}" y="{ch.Y(last[key]) - 10:.1f}" text-anchor="end">{num(last[key], 1)}</text>')
    ch.add(f'<text class="vlabel muted" x="{ch.X(ds[0]):.1f}" y="{ch.Y(first[key]) - 10:.1f}" text-anchor="start">{num(first[key], 1)}</text>')
    seen, labs = set(), []
    for x, c in zip(ds, comp):
        dd = d(c["date"])
        if (dd.year, dd.month) not in seen and len(labs) < 12:
            seen.add((dd.year, dd.month))
            labs.append((x, MESES[dd.month - 1]))
    ch.xlabels(labs[::2] if len(labs) > 7 else labs)
    return ch.svg(f"{label} según la MED")


def chart_sleep(rows):
    allp = [(i, r["sleep"]) for i, r in enumerate(rows) if r["sleep"]]
    pts = [(i, v) for i, v in allp if v >= SLEEP_PARTIAL_H]
    partial = [(i, v) for i, v in allp if v < SLEEP_PARTIAL_H]
    ch = Chart(h=230)
    n = len(rows)
    ch.scales(0, n - 1, 0, 10)
    ch.yaxis([0, 2, 4, 6, 8, 10], lambda v: f"{int(v)} h")
    y7 = ch.Y(7)
    ch.add(f'<line class="ref" x1="{ch.ml}" x2="{ch.w - ch.mr}" y1="{y7:.1f}" y2="{y7:.1f}"/>')
    ch.add(f'<text class="annot" x="{ch.w - ch.mr - 4}" y="{y7 - 5:.1f}" text-anchor="end">7 h</text>')
    month_labels(rows, ch)
    for i, v in pts:
        ch.add(f'<circle class="dot-sleep" cx="{ch.X(i):.1f}" cy="{ch.Y(min(v, 9.5)):.1f}" r="3" '
               f'data-tip="{esc(fdate(rows[i]["date"]))} · {num(v, 1)} h dormido"/>')
    for i, v in partial:
        ch.add(f'<circle class="dot-partial" cx="{ch.X(i):.1f}" cy="{ch.Y(v):.1f}" r="3.5" '
               f'data-tip="{esc(fdate(rows[i]["date"]))} · {num(v, 1)} h · noche probablemente capturada a medias"/>')
    # media móvil de 7 noches con dato
    ma = []
    for k, (i, v) in enumerate(pts):
        win = [p[1] for p in pts[max(0, k - 6):k + 1]]
        ma.append(f'{ch.X(i):.1f},{ch.Y(sum(win) / len(win)):.1f}')
    if ma:
        ch.add(f'<polyline class="line sleep-line" points="{" ".join(ma)}"/>')
    return ch.svg("Horas dormidas por noche")


def chart_bloat(bl, key, fmt, label):
    rows = [b for b in bl if b[key] is not None]
    if not rows:
        return ""
    vals = [b[key] for b in rows]
    lo = 0
    hi = max(vals) * 1.18
    ch = Chart(w=340, h=210, ml=50, mt=18, mb=40)
    ch.scales(-0.5, len(rows) - 0.5, lo, hi)
    ch.yaxis(nice_ticks(lo, hi, 3), (lambda v: f"{num(v)} h") if key == "sleep" else fmt)
    bw = 44
    for i, b in enumerate(rows):
        x = ch.X(i) - bw / 2
        y = ch.Y(b[key])
        n = b["n_sleep"] if key == "sleep" else b["n"]
        ch.add(f'<path class="bar sev{b["sev"]}" d="{bar_path(x, y, bw, ch.Y(0) - y)}" '
               f'data-tip="{esc(SEV_LABEL[b["sev"]])} · {esc(fmt(b[key]))} · {n} días"/>')
        ch.add(f'<text class="vlabel" x="{ch.X(i):.1f}" y="{y - 6:.1f}" text-anchor="middle">{esc(fmt(b[key]))}</text>')
    ch.xlabels([(i, f"{SEV_LABEL[b['sev']]}|n={b['n_sleep'] if key == 'sleep' else b['n']}") for i, b in enumerate(rows)])
    return ch.svg(label)


def chart_bars(cats, vals, fmt, classes, tips, w=560, h=230, ref=None, signed=False, ml=46, label="", ymin=None):
    """Barras verticales genéricas (admite negativas). ref = (valor, etiqueta)."""
    vs = [v for v in vals if v is not None]
    hi = max(vs + ([ref[0]] if ref else [])) if vs else 1
    lo = min(vs + [0]) if signed else (ymin if ymin is not None else 0)
    span = (hi - lo) or 1
    hi += span * 0.16
    if signed and lo < 0:
        lo -= span * 0.16
    ch = Chart(w=w, h=h, ml=ml, mt=18, mb=40 if any("|" in c for c in cats) else 28)
    ch.scales(-0.5, len(cats) - 0.5, lo, hi)
    ch.yaxis(nice_ticks(lo, hi, 4), fmt)
    z = ch.Y(max(lo, 0) if not signed else 0)
    if signed:
        ch.add(f'<line class="zero" x1="{ch.ml}" x2="{ch.w - ch.mr}" y1="{z:.1f}" y2="{z:.1f}"/>')
    if ref:
        y = ch.Y(ref[0])
        ch.add(f'<line class="line target" x1="{ch.ml}" x2="{ch.w - ch.mr}" y1="{y:.1f}" y2="{y:.1f}"/>')
    bw = min(56, (ch.w - ch.ml - ch.mr) / len(cats) * 0.62)
    for i, v in enumerate(vals):
        if v is None:
            continue
        x = ch.X(i) - bw / 2
        y = ch.Y(v)
        if v >= 0 or not signed:
            ch.add(f'<path class="bar {classes[i]}" d="{bar_path(x, y, bw, z - y)}" data-tip="{esc(tips[i])}"/>')
            clash = ref and abs((y - 6) - ch.Y(ref[0])) < 12 and z - y > 30
            if clash:  # la etiqueta chocaría con la línea de referencia → dentro de la barra
                ch.add(f'<text class="vlabel inside" x="{ch.X(i):.1f}" y="{y + 18:.1f}" text-anchor="middle">{esc(fmt(v))}</text>')
            else:
                ch.add(f'<text class="vlabel" x="{ch.X(i):.1f}" y="{y - 6:.1f}" text-anchor="middle">{esc(fmt(v))}</text>')
        else:
            ch.add(f'<path class="bar {classes[i]}" d="{bar_path_down(x, z, bw, y - z)}" data-tip="{esc(tips[i])}"/>')
            ch.add(f'<text class="vlabel" x="{ch.X(i):.1f}" y="{y + 15:.1f}" text-anchor="middle">{esc(fmt(v))}</text>')
    ch.xlabels(list(enumerate(cats)))
    return ch.svg(label)


def chart_grouped(cats, series, fmt, w=560, h=230, label="", signed=False):
    """series = [(nombre, clase, valores, tips)] → barras agrupadas con hueco de 2px."""
    allv = [v for _, _, vs, _ in series for v in vs if v is not None]
    hi = max(allv + [0])
    lo = min(allv + [0]) if signed else 0
    span = (hi - lo) or 1
    hi += span * 0.18
    if signed and lo < 0:
        lo -= span * 0.18
    ch = Chart(w=w, h=h, ml=46, mt=18, mb=28)
    ch.scales(-0.5, len(cats) - 0.5, lo, hi)
    ch.yaxis(nice_ticks(lo, hi, 4), fmt)
    z = ch.Y(0)
    if signed:
        ch.add(f'<line class="zero" x1="{ch.ml}" x2="{ch.w - ch.mr}" y1="{z:.1f}" y2="{z:.1f}"/>')
    k = len(series)
    group = min(120, (ch.w - ch.ml - ch.mr) / len(cats) * 0.7)
    bw = (group - 2 * (k - 1)) / k
    for i in range(len(cats)):
        for j, (_, cls, vs, tips) in enumerate(series):
            v = vs[i]
            if v is None:
                continue
            x = ch.X(i) - group / 2 + j * (bw + 2)
            y = ch.Y(v)
            if v >= 0:
                ch.add(f'<path class="bar {cls}" d="{bar_path(x, y, bw, z - y)}" data-tip="{esc(tips[i])}"/>')
                ch.add(f'<text class="vlabel" x="{x + bw / 2:.1f}" y="{y - 6:.1f}" text-anchor="middle">{esc(fmt(v))}</text>')
            else:
                ch.add(f'<path class="bar {cls}" d="{bar_path_down(x, z, bw, y - z)}" data-tip="{esc(tips[i])}"/>')
                ch.add(f'<text class="vlabel" x="{x + bw / 2:.1f}" y="{y + 15:.1f}" text-anchor="middle">{esc(fmt(v))}</text>')
    ch.xlabels(list(enumerate(cats)))
    return ch.svg(label)


# ───────────────────────── HTML ─────────────────────────
CSS = """
:root{color-scheme:light;
 --canvas:#e9eef3;--bg:#f6f8fa;--surface:#fff;--surface-2:#eef2f6;--ink:#142235;--muted:#566678;
 --line:#728397;--line-soft:#dbe2e9;--primary:#155db8;--primary-soft:#e5effd;--protein:#087a55;
 --fat:#b84620;--sleep:#6177d8;--special:#6747c7;--band:rgba(103,71,199,.10);--maint:rgba(8,122,85,.12);
 --s1:#155db8;--up:#b84620;--down:#155db8;--t-pauta:#155db8;--t-saltada:#087a55;--t-flexible:#b84620;--t-fase:#6747c7;--sev0:#c3d3e6;--sev1:#8fb0dc;--sev2:#4f7fc4;--sev3:#1b4f9c;}
@media (prefers-color-scheme:dark){:root{color-scheme:dark;
 --canvas:#090d12;--bg:#0e1319;--surface:#161c24;--surface-2:#202936;--ink:#f3f6fa;--muted:#acb8c6;
 --line:#748397;--line-soft:#303b49;--primary:#7eaeff;--primary-soft:#1d304a;--protein:#2fb07c;
 --fat:#e8784a;--sleep:#8a9cf5;--special:#b49aff;--band:rgba(194,167,255,.12);--maint:rgba(47,176,124,.16);
 --s1:#5b8fe8;--up:#e8784a;--down:#5b8fe8;--t-pauta:#5b8fe8;--t-saltada:#2fb07c;--t-flexible:#e8784a;--t-fase:#8b6cf0;--sev0:#2c3b52;--sev1:#3c5a8c;--sev2:#5b8fe8;--sev3:#9dbdf5;}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.55 Onest,ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;-webkit-font-smoothing:antialiased}
.wrap{max-width:980px;margin:0 auto;padding:32px 20px 80px}
h1,h2,h3{font-family:"Plus Jakarta Sans",Onest,ui-sans-serif,system-ui,sans-serif;letter-spacing:-.01em;margin:0}
.hero{background:linear-gradient(135deg,#0d4a93,#155db8 55%,#3159d9);color:#fff;border-radius:22px;padding:30px 30px 26px;box-shadow:0 28px 90px rgb(15 27 42/12%)}
.hero .eyebrow{text-transform:uppercase;letter-spacing:.12em;font-size:12px;opacity:.85;font-weight:600}
.hero h1{font-size:34px;line-height:1.15;margin:8px 0 6px}
.hero p{margin:0;opacity:.9;max-width:640px}
.hero .meta{margin-top:14px;font-size:13px;opacity:.85}
.tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px;margin:18px 0 8px}
.tile{background:var(--surface);border:1px solid var(--line-soft);border-radius:16px;padding:16px 18px;box-shadow:0 8px 24px rgb(15 27 42/5%)}
.tile .k{font-size:12px;color:var(--muted);font-weight:600;text-transform:uppercase;letter-spacing:.06em}
.tile .v{font-family:"Plus Jakarta Sans",sans-serif;font-size:30px;font-weight:700;line-height:1.1;margin:6px 0 2px;font-variant-numeric:tabular-nums}
.tile .v small{font-size:15px;font-weight:600;color:var(--muted)}
.tile .s{font-size:13px;color:var(--muted)}
.tile .delta{font-size:12px;font-weight:600;color:var(--muted);margin-top:4px}
section{background:var(--surface);border:1px solid var(--line-soft);border-radius:22px;padding:24px 24px 20px;margin-top:18px;box-shadow:0 8px 24px rgb(15 27 42/5%)}
section h2{font-size:21px;display:flex;align-items:baseline;gap:10px}
section h2 .n{font-size:13px;color:var(--primary);font-weight:700;background:var(--primary-soft);border-radius:999px;padding:2px 10px}
.lead{color:var(--muted);margin:6px 0 14px;max-width:760px}
.chart{width:100%;height:auto;display:block;overflow:visible}
.chart .grid{stroke:var(--line-soft);stroke-width:1}
.chart .zero{stroke:var(--line);stroke-width:1}
.chart .ref{stroke:var(--protein);stroke-width:1.5;stroke-dasharray:4 4}
.chart .tick{fill:var(--muted);font-size:var(--tick,11px);font-variant-numeric:tabular-nums}
.chart .annot{fill:var(--muted);font-size:var(--tick,11px);font-weight:600}
.chart .vlabel{paint-order:stroke;stroke:var(--surface);stroke-width:3px;stroke-linejoin:round;fill:var(--ink);font-size:calc(var(--tick,11px) + 1px);font-weight:700;font-variant-numeric:tabular-nums}
.chart .vlabel.inside{fill:#fff;stroke:none}
.chart .vlabel.muted{fill:var(--muted);font-weight:600}
.chart .line{fill:none;stroke-width:2;stroke-linejoin:round;stroke-linecap:round}
.chart .line.s1{stroke:var(--s1)} .chart .line.fat{stroke:var(--fat)} .chart .line.protein{stroke:var(--protein)}
.chart .line.target{stroke:var(--ink);stroke-width:1.5;stroke-dasharray:5 4;opacity:.7}
.chart .line.sleep-line{stroke:var(--ink);stroke-width:2;opacity:.75}
.chart .dot{stroke:var(--surface);stroke-width:2}
.chart .dot.s1{fill:var(--s1)} .chart .dot.fat{fill:var(--fat)} .chart .dot.protein{fill:var(--protein)}
.chart .dot-faint{fill:var(--line);opacity:.45}
.chart .med-tick{stroke:var(--special);stroke-width:2;stroke-linecap:round}
.chart .med-lab{fill:var(--special);font-size:10px;font-weight:700}
.chart .band{fill:var(--band)}
.chart .maint{fill:var(--maint)}
.chart .bar{stroke:var(--surface);stroke-width:1}
.chart .bar.s1{fill:var(--s1)} .chart .bar.s1.special,.chart .bar.special{fill:var(--t-fase)}
.chart .bar.up{fill:var(--up)} .chart .bar.down{fill:var(--down)} .chart .bar.sleep{fill:var(--sleep);opacity:.55;stroke:none}
.chart .bar.sev0{fill:var(--sev0)} .chart .bar.sev1{fill:var(--sev1)} .chart .bar.sev2{fill:var(--sev2)} .chart .bar.sev3{fill:var(--sev3)}
.chart .dot-sleep{fill:var(--sleep);opacity:.6}
.chart .dot-partial{fill:none;stroke:var(--fat);stroke-width:1.5}
.chart .hit{fill:transparent}
.chart [data-tip]{cursor:default}
.chart path[data-tip]:hover,.chart circle[data-tip]:hover{filter:brightness(1.12)}
.legend{display:flex;flex-wrap:wrap;gap:16px;font-size:12px;color:var(--muted);margin:8px 0 2px}
.legend i{display:inline-block;width:12px;height:12px;border-radius:3px;margin-right:6px;vertical-align:-2px}
.legend i.l{height:3px;border-radius:2px;vertical-align:3px;width:16px}
.legend i.dia{transform:rotate(45deg);width:9px;height:9px;border-radius:1px}
.grid2{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:16px}
.grid3{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:14px}
.card .chart .vlabel{stroke:var(--surface-2)}
.card{background:var(--surface-2);border-radius:16px;padding:14px 14px 8px}
.card h3{font-size:15px}
.card .sub{font-size:12px;color:var(--muted);margin:2px 0 6px}
.facts{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:10px;margin-top:14px}
.fact{border-left:3px solid var(--primary);padding:4px 0 4px 12px}
.fact b{display:block;font-size:15px}
.fact span{font-size:13px;color:var(--muted)}
.callout{background:var(--primary-soft);border-radius:16px;padding:16px 18px;margin-top:14px}
.callout.warn{background:color-mix(in srgb,var(--fat) 12%,transparent)}
.callout h3{font-size:15px;margin-bottom:6px}
.callout ol,.callout ul{margin:6px 0 0;padding-left:20px}
.callout li{margin:4px 0}
table{width:100%;border-collapse:collapse;font-size:13px;font-variant-numeric:tabular-nums}
th,td{text-align:right;padding:7px 8px;border-bottom:1px solid var(--line-soft)}
th:first-child,td:first-child{text-align:left}
th{color:var(--muted);font-weight:600;font-size:12px}
details{margin-top:12px}
summary{cursor:pointer;color:var(--primary);font-weight:600;font-size:13px}
.pill{display:inline-block;font-size:11px;font-weight:700;border-radius:999px;padding:2px 9px;background:var(--surface-2);color:var(--muted);margin-left:6px;vertical-align:2px}
.pill.ok{background:color-mix(in srgb,var(--protein) 16%,transparent);color:var(--protein)}
.pill.mid{background:color-mix(in srgb,#946200 16%,transparent);color:#946200}
.pill.low{background:color-mix(in srgb,var(--fat) 16%,transparent);color:var(--fat)}
.topnav{position:sticky;top:0;z-index:5;display:flex;gap:6px;overflow-x:auto;padding:10px 2px;margin:10px -2px 0;background:color-mix(in srgb,var(--bg) 88%,transparent);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);scrollbar-width:none}
.topnav::-webkit-scrollbar{display:none}
.topnav a{flex:none;font-size:13px;font-weight:600;color:var(--muted);text-decoration:none;padding:7px 13px;border-radius:999px;background:var(--surface);border:1px solid var(--line-soft);transition:background .15s,color .15s}
.topnav a:hover,.topnav a.on{background:var(--primary);color:#fff;border-color:var(--primary)}
section{scroll-margin-top:64px}
.ins-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:12px}
.ins{position:relative;background:var(--surface-2);border-radius:16px;padding:16px 16px 12px 16px;border-left:4px solid var(--primary);transition:transform .15s,box-shadow .15s}
.ins:hover{transform:translateY(-2px);box-shadow:0 10px 26px rgb(15 27 42/10%)}
.ins.good{border-left-color:var(--protein)}
.ins-n{font-family:"Plus Jakarta Sans",sans-serif;font-size:12px;font-weight:700;color:var(--muted);letter-spacing:.06em}
.ins h3{font-size:16px;line-height:1.3;margin:4px 0 6px}
.ins p{margin:0;font-size:14px;color:var(--muted)}
.ins-meta{margin-top:10px;font-size:12px;color:var(--muted);display:flex;align-items:center;gap:6px}
.ins-meta .pill{margin-left:0}
.cal-wrap{overflow-x:auto;padding:4px 0}
.cal-svg{min-width:520px}
.chart .cal{stroke:var(--surface);stroke-width:1}
.chart .cal:hover{stroke:var(--ink);stroke-width:1.5}
.t-pauta{fill:var(--t-pauta);background:var(--t-pauta)} .t-saltada{fill:var(--t-saltada);background:var(--t-saltada)}
.t-flexible{fill:var(--t-flexible);background:var(--t-flexible)} .t-fase{fill:var(--t-fase);background:var(--t-fase)}
.chart .cal.empty{fill:var(--surface-2)}
i.sw{display:inline-block;width:12px;height:12px;border-radius:3px;margin-right:6px;vertical-align:-2px}
.stack{display:flex;gap:2px;height:16px;border-radius:8px;overflow:hidden;margin:14px 0 6px}
.stack .seg{min-width:4px}
table.types td:first-child{white-space:nowrap}
.tscroll{overflow-x:auto}
.tscroll td,.tscroll th{white-space:nowrap}
@media (max-width:640px){svg.chart[style*="--tick:11px"]{--tick:19px !important}svg.chart[style*="--tick:13.5px"]{--tick:15px !important}.wrap{padding:16px 12px 60px}section{padding:18px 14px}.hero{padding:22px 20px}.hero h1{font-size:27px}}
.tabs{display:inline-flex;gap:4px;background:var(--surface-2);padding:4px;border-radius:999px;margin:4px 0 10px;flex-wrap:wrap}
.tabs button{font:inherit;font-size:13px;font-weight:600;border:0;background:transparent;color:var(--muted);padding:7px 14px;border-radius:999px;cursor:pointer}
.tabs button[aria-selected="true"]{background:var(--surface);color:var(--ink);box-shadow:0 2px 8px rgb(15 27 42/10%)}
.cap{font-size:12px;color:var(--muted);margin:6px 0 0}
.sim{background:linear-gradient(160deg,var(--primary-soft),var(--surface-2));border-radius:18px;padding:18px}
.presets{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:16px}
.presets button{font:inherit;font-size:13px;font-weight:600;border:1px solid var(--line-soft);background:var(--surface);color:var(--ink);padding:8px 14px;border-radius:999px;cursor:pointer}
.presets button.on{background:var(--primary);border-color:var(--primary);color:#fff}
.sim-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:20px;align-items:center}
.controls label{display:block;font-size:14px;font-weight:600;margin-bottom:16px}
.controls output{float:right;font-family:"Plus Jakarta Sans",sans-serif;color:var(--primary);font-weight:700}
input[type=range]{width:100%;margin-top:10px;accent-color:var(--primary);height:28px}
.sim-out{background:var(--surface);border-radius:16px;padding:18px;text-align:center;box-shadow:0 8px 24px rgb(15 27 42/6%)}
.sim-out .big{font-family:"Plus Jakarta Sans",sans-serif;font-size:44px;font-weight:700;line-height:1;font-variant-numeric:tabular-nums}
.sim-out .lbl{font-size:13px;color:var(--muted);margin-top:6px;font-weight:600}
.sim-out .row{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-top:16px}
.sim-out .row b{display:block;font-size:17px;font-variant-numeric:tabular-nums}
.sim-out .row span{font-size:11px;color:var(--muted)}
.meter{position:relative;height:10px;background:var(--surface-2);border-radius:999px;margin-top:18px;overflow:hidden}
.meter-zero{position:absolute;left:50%;top:0;bottom:0;width:2px;background:var(--line)}
.meter-bar{position:absolute;top:0;bottom:0;border-radius:999px;transition:all .2s}
.meter-lab{display:flex;justify-content:space-between;font-size:11px;color:var(--muted);margin-top:4px}
.sim-out.down .big{color:var(--protein)} .sim-out.up .big{color:var(--fat)}
@media (prefers-reduced-motion:reduce){.meter-bar,.ins{transition:none}}
.foot{color:var(--muted);font-size:12px;margin-top:26px;text-align:center}
#tip{position:fixed;pointer-events:none;background:var(--ink);color:var(--surface);font-size:12px;font-weight:600;padding:7px 10px;border-radius:10px;max-width:280px;opacity:0;transition:opacity .08s;z-index:10;box-shadow:0 8px 24px rgb(0 0 0/20%)}
@media (prefers-reduced-motion:reduce){#tip{transition:none}}
@media print{body{background:#fff}.hero{box-shadow:none}section,.tile{box-shadow:none;break-inside:avoid}#tip{display:none}}
"""

JS = r"""
const tip=document.getElementById('tip');
document.addEventListener('pointermove',e=>{const t=e.target.closest('[data-tip]');
 if(!t){tip.style.opacity=0;return}
 tip.textContent=t.getAttribute('data-tip');tip.style.opacity=1;
 const w=tip.offsetWidth,x=Math.min(e.clientX+14,innerWidth-w-8);tip.style.left=x+'px';tip.style.top=(e.clientY+16)+'px';});
document.addEventListener('pointerleave',()=>tip.style.opacity=0);
document.querySelectorAll('.tabs').forEach(tb=>tb.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;
 tb.querySelectorAll('button').forEach(x=>x.setAttribute('aria-selected',x===b));
 document.querySelectorAll('.views[data-group="'+tb.dataset.group+'"] > div').forEach(v=>v.hidden=v.dataset.view!==b.dataset.view);}));
const fmt=(v,d=0)=>{let [a,b]=Math.abs(v).toFixed(d).split('.');a=a.replace(/\B(?=(\d{3})+(?!\d))/g,'.');const s=b?a+','+b:a;return (v<0&&s!=='0'&&s!=='0,0'&&s!=='0,00'?'−':'')+s};
const sim=document.getElementById('sim');
if(sim){const c=JSON.parse(sim.dataset.cfg),im=document.getElementById('i-m'),ix=document.getElementById('i-x');
 const upd=()=>{const m=+im.value,x=+ix.value,avg=c.pauta+m*x/7,bal=avg-c.tdee,kg=bal*7/c.kcalkg;
  document.getElementById('o-m').textContent=fmt(m,1);document.getElementById('o-x').textContent='+'+fmt(x)+' kcal';
  document.getElementById('o-kg').textContent=(kg>0.005?'+':'')+fmt(kg,2);
  document.getElementById('o-lbl').textContent=Math.abs(kg)<0.05?'kg por semana · mantienes':(kg<0?'kg por semana · bajas':'kg por semana · subes');
  document.getElementById('o-avg').textContent=fmt(avg);document.getElementById('o-bal').textContent=(bal>0?'+':'')+fmt(bal)+' kcal';
  document.getElementById('o-4w').textContent=(kg>0.005?'+':'')+fmt(kg*4,1)+' kg';
  const out=sim.querySelector('.sim-out');out.classList.toggle('down',kg<-0.05);out.classList.toggle('up',kg>0.05);
  const p=Math.max(-1,Math.min(1,kg/0.6))*50,bar=document.getElementById('o-bar');
  bar.style.left=(p<0?50+p:50)+'%';bar.style.width=Math.abs(p)+'%';bar.style.background=kg<0?'var(--protein)':'var(--fat)';};
 im.oninput=ix.oninput=()=>{sim.querySelectorAll('.presets button').forEach(b=>b.classList.remove('on'));upd()};
 sim.querySelectorAll('.presets button').forEach(b=>b.onclick=()=>{im.value=b.dataset.m;ix.value=b.dataset.x;
  sim.querySelectorAll('.presets button').forEach(x=>x.classList.toggle('on',x===b));upd()});upd();}
const links=[...document.querySelectorAll('.topnav a')],secs=links.map(a=>document.querySelector(a.getAttribute('href')));
const io=new IntersectionObserver(es=>es.forEach(e=>{if(e.isIntersecting){links.forEach(a=>a.classList.toggle('on',a.getAttribute('href')==='#'+e.target.id));
 const on=links.find(a=>a.classList.contains('on'));on&&on.scrollIntoView({block:'nearest',inline:'center'});}}),{rootMargin:'-45% 0px -50% 0px'});
secs.forEach(s=>s&&io.observe(s));
"""


def confidence(n):
    if n >= 60:
        return '<span class="pill ok">fiabilidad alta</span>'
    if n >= 20:
        return '<span class="pill mid">fiabilidad media</span>'
    return '<span class="pill low">pocos datos</span>'


def delta_txt(prev, key, cur, dec=0, unit=""):
    if not prev or prev.get(key) is None or cur is None:
        return ""
    v = cur - prev[key]
    return f'<div class="delta">{num(v, dec, sign=True)}{unit} vs perfil del {fdate(prev["exported"], True)}</div>'


def build(model, prev):
    rows, med = model["rows"], model["med"]
    last = rows[-1]["date"]
    a = (d(last) - timedelta(MAINT_WINDOW_DAYS - 1)).isoformat()
    mt = maintenance(rows, a, last)
    m_all = maintenance(rows, rows[0]["date"], last)
    weeks = weekly(rows)
    hd = high_days(rows)
    evs = events(rows)
    comp = composition(med)
    hab = habits(rows)
    c_first = next((c for c in comp if c["date"] >= rows[0]["date"]), comp[0]) if comp else None
    c_last = comp[-1] if comp else None
    # MED justo antes del periodo con ingesta (punto de partida del análisis)
    c_start = max((c for c in comp if c["date"] <= rows[0]["date"]), key=lambda c: c["date"], default=c_first)

    summary = dict(
        exported=model["exported"], tdee=mt and mt["tdee"], intake=mt and mt["intake"],
        kg_week=mt and mt["kg_week"], fat_pct=c_last and c_last["pct"], fat=c_last and c_last["fat"],
        mus=c_last and c_last["mus"], weight=c_last and c_last["w"], sleep=hab["sleep_mean"],
    )

    peak_k = max(hd["mean_by_day"].items(), key=lambda kv: kv[1][0])[0] if hd["mean_by_day"] else None
    back_k = next((k for k, (v, _) in hd["mean_by_day"].items() if peak_k and k > peak_k and v <= 0), None)
    peak_v = hd["mean_by_day"][peak_k][0] if peak_k else None
    max_single = max((v for x in hd["days"] for v in x["seq"] if v is not None), default=None)

    H = []
    H.append(f"""<!doctype html><html lang="es"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Perfil Fuelboard · {fdate(model['exported'], True)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Onest:wght@400;600;700&family=Plus+Jakarta+Sans:wght@600;700&display=swap" rel="stylesheet">
<style>{CSS}</style></head><body><div id="tip" role="tooltip"></div><div class="wrap">""")

    # ── portada
    H.append(f"""<header class="hero"><div class="eyebrow">Fuelboard · Perfil personal</div>
<h1>Qué te funciona, en tus números</h1>
<p>Un estudio de {len(rows)} días de comida, báscula, sueño y entrenos, contrastado con las {len(med)} MED de Regenera.
El sistema informa; las decisiones de pauta se hablan con el nutricionista.</p>
<div class="meta">Datos del {fdate(rows[0]['date'], True)} al {fdate(last, True)} · {num(model['n_meals'])} comidas registradas ·
{sum(1 for r in rows if r['w'])} pesajes · {hab['sleep_n']} noches con reloj · export del {fdate(model['exported'], True)}</div></header>""")

    tiles = []
    if mt:
        tiles.append(f"""<div class="tile"><div class="k">Tu mantenimiento</div><div class="v">{num(round(mt['tdee'], -1))} <small>kcal</small></div>
<div class="s">margen {num(round(min(mt['lo'], mt['hi']), -1))}–{num(round(max(mt['lo'], mt['hi']), -1))} · en kcal tal como las registras</div>{delta_txt(prev, 'tdee', mt['tdee'], 0, ' kcal')}</div>""")
        tiles.append(f"""<div class="tile"><div class="k">Ritmo actual</div><div class="v">{num(mt['kg_week'], 2, sign=True)} <small>kg/sem</small></div>
<div class="s">comiendo {num(mt['intake'])} kcal/día de media (últimas {MAINT_WINDOW_DAYS // 7} semanas)</div>{delta_txt(prev, 'kg_week', mt['kg_week'], 2, ' kg/sem')}</div>""")
    if c_last:
        tiles.append(f"""<div class="tile"><div class="k">Grasa (MED)</div><div class="v">{num(c_last['pct'], 1)} <small>%</small></div>
<div class="s">{num(c_last['fat'], 1)} kg · MED del {fdate(c_last['date'])}</div>{delta_txt(prev, 'fat_pct', c_last['pct'], 1, ' pp')}</div>""")
    if c_start and c_last:
        tiles.append(f"""<div class="tile"><div class="k">Desde {fdate(c_start['date'])}</div><div class="v">{num(c_last['w'] - c_start['w'], 1, sign=True)} <small>kg</small></div>
<div class="s">grasa {num(c_last['fat'] - c_start['fat'], 1, sign=True)} · músculo {num(c_last['mus'] - c_start['mus'], 1, sign=True)} kg</div></div>""")
    H.append(f'<!--NAV--><div class="tiles">{"".join(tiles)}</div>')

    # ═════════════ v2: patrones, calendario, semana, simulador ═════════════
    wa = week_analysis(rows)
    fm = flex_meals(model, rows)
    sc = scenarios(wa, mt, fm)
    eq = excess_quality(rows)
    evd = event_details(rows, evs)
    ins = insights(model, wa, fm, sc, eq, hd, evd, hab, rows)

    # ── hallazgos
    cards = []
    for k, it in enumerate(ins, 1):
        cards.append(f"""<article class="ins {it['kind']}"><div class="ins-n">{k:02d}</div>
<h3>{esc(it['title'])}</h3><p>{esc(it['body'])}</p><div class="ins-meta">{confidence(it['n'])} <span>basado en {it['n']} datos</span></div></article>""")
    H.append(f"""<section><h2><span class="n">#</span>Lo que no se ve a simple vista</h2>
<p class="lead">Patrones que salen de cruzar todo lo que registras. Solo aparecen si los datos los sostienen; cada uno dice con cuántos datos se ha calculado.</p>
<div class="ins-grid">{"".join(cards)}</div></section>""")

    # ── calendario
    R = [r for r in rows if r["kcal"]]
    first_monday = d(rows[0]["date"]) - timedelta(d(rows[0]["date"]).weekday())
    last_day = d(rows[-1]["date"])
    nweeks = (last_day - first_monday).days // 7 + 1
    byd = {r["date"]: r for r in rows}
    cell, gap = 15, 3
    cw = 34 + nweeks * (cell + gap)
    ch_h = 22 + 7 * (cell + gap)
    parts = []
    for k, lab in enumerate(DOW):
        if k % 2 == 0:
            parts.append(f'<text class="tick" x="28" y="{22 + k * (cell + gap) + 11}" text-anchor="end">{lab}</text>')
    seen_m = set()
    for wkn in range(nweeks):
        x = 34 + wkn * (cell + gap)
        for k in range(7):
            day = first_monday + timedelta(wkn * 7 + k)
            ks = day.isoformat()
            y = 22 + k * (cell + gap)
            if day.day == 1 or (wkn == 0 and k == 0):
                if (day.year, day.month) not in seen_m:
                    seen_m.add((day.year, day.month))
                    parts.append(f'<text class="tick" x="{x}" y="12">{MESES[day.month - 1]}</text>')
            r = byd.get(ks)
            if not r or not r["kcal"]:
                if r:
                    parts.append(f'<rect class="cal empty" x="{x}" y="{y}" width="{cell}" height="{cell}" rx="3"/>')
                continue
            t = r.get("type", "pauta")
            lab = dict(DAY_TYPES)[t]
            extra = ""
            if r["flexmeals"]:
                extra = " (" + ", ".join(MEAL_LABEL.get(m, m).lower() for m in r["flexmeals"]) + ")"
            if r["phase"]:
                extra = f" ({r['phase']})"
            tip = f"{DOW[day.weekday()].lower()} {fdate(ks)} · {lab}{extra} · {num(r['kcal'])} kcal"
            if r["w"]:
                tip += f" · {num(r['w'], 1)} kg"
            if r["steps"]:
                tip += f" · {num(r['steps'])} pasos"
            if r["sleep"] and r["sleep"] >= SLEEP_PARTIAL_H:
                tip += f" · {num(r['sleep'], 1)} h sueño"
            if r["bloat"]:
                tip += f" · hinchazón {SEV_LABEL[r['bloat']].lower()}"
            parts.append(f'<rect class="cal t-{t}" x="{x}" y="{y}" width="{cell}" height="{cell}" rx="3" data-tip="{esc(tip)}"/>')
    cal_svg = f'<svg class="chart cal-svg" viewBox="0 0 {cw} {ch_h}" style="--tick:10px;max-width:{cw * 1.5:.0f}px" role="img" aria-label="Calendario de días por tipo">{"".join(parts)}</svg>'
    seg = "".join(f'<div class="seg t-{t["key"]}" style="flex:{t["n"]}" data-tip="{esc(t["label"])} · {t["n"]} días · {num(t["kcal"])} kcal de media"></div>' for t in wa["types"] if t["n"])
    trows = "".join(f'<tr><td><i class="sw t-{t["key"]}"></i>{esc(t["label"])}</td><td>{t["n"]}</td><td>{num(100 * t["pct"])} %</td><td>{num(t["kcal"])}</td><td>{num(t["dev"], 0, sign=True)}</td><td>{num(t["prot"])}</td><td><b>{num(100 * t["over_share"])} %</b></td></tr>' for t in wa["types"])
    H.append(f"""<section><h2><span class="n">#</span>Tus días de un vistazo</h2>
<p class="lead">Cada cuadrado es un día, coloreado según cómo fue. Pasa el dedo o el ratón para ver el detalle: kcal, peso, pasos, sueño y comidas flexibles.</p>
<div class="cal-wrap">{cal_svg}</div>
<div class="legend"><span><i class="sw t-pauta"></i>Pauta</span><span><i class="sw t-saltada"></i>Saltada sin marcar (más de {SKIP_MARGIN} kcal sobre la pauta)</span><span><i class="sw t-flexible"></i>Flexible (alguna comida marcada)</span><span><i class="sw t-fase"></i>Fase especial</span></div>
<div class="stack">{seg}</div>
<div class="tscroll"><table class="types"><tr><th>Tipo de día</th><th>Días</th><th>% días</th><th>kcal media</th><th>vs pauta</th><th>Proteína g</th><th>Parte de lo que te pasas</th></tr>{trows}</table></div>
</section>""")

    # ── tu semana (con selector)
    dw = wa["dow"]
    weekend = ["s1"] * 5 + ["special"] * 2
    v_kcal = chart_bars(DOW, [x["kcal"] for x in dw], lambda v: num(v), weekend,
                        [f"{DOW[x['k']]} · {num(x['kcal'])} kcal de media · {x['n']} días" for x in dw],
                        w=640, ref=(rows[-1]["target"], "pauta"), ymin=1000, label="kcal por día de la semana")
    v_off = chart_bars(DOW, [100 * x["off"] for x in dw], lambda v: f"{num(v)} %", ["up"] * 7,
                       [f"{DOW[x['k']]} · {num(100 * x['off'])} % de días fuera de pauta ({num(100 * x['flex'])} % flexibles)" for x in dw],
                       w=640, label="% de días fuera de pauta por día de la semana")
    v_steps = chart_bars(DOW, [x["steps"] for x in dw], lambda v: num(v), weekend,
                         [f"{DOW[x['k']]} · {num(x['steps'])} pasos de media" for x in dw], w=640, label="pasos por día de la semana")
    v_w = chart_bars(DOW, [x["wdev"] for x in dw], lambda v: (num(v, 1, sign=True) + " kg") if v else "0",
                     ["up" if (x["wdev"] or 0) > 0 else "down" for x in dw],
                     [f"{DOW[x['k']]} · {num(x['wdev'], 2, sign=True)} kg frente a tu tendencia · {x['n_w']} pesajes" for x in dw],
                     w=640, signed=True, label="peso frente a la tendencia por día de la semana")
    mv = wa["move"]
    H.append(f"""<section><h2><span class="n">#</span>Tu semana</h2>
<p class="lead">De lunes a viernes comes <b>{num(wa['kcal_wk'])}</b> kcal de media; el fin de semana, <b>{num(wa['kcal_we'])}</b>. Cambia de vista para ver qué más se mueve con el día de la semana.</p>
<div class="tabs" role="tablist" data-group="dow">
<button role="tab" aria-selected="true" data-view="kcal">kcal</button><button role="tab" data-view="off">Fuera de pauta</button>
<button role="tab" data-view="steps">Pasos</button><button role="tab" data-view="w">Peso vs tendencia</button></div>
<div class="views" data-group="dow">
<div data-view="kcal">{v_kcal}<p class="cap">Fin de semana en morado. La línea discontinua es la pauta.</p></div>
<div data-view="off" hidden>{v_off}<p class="cap">Porcentaje de días flexibles, saltados o de fase especial.</p></div>
<div data-view="steps" hidden>{v_steps}<p class="cap">Entre semana, los días con más pasos suelen ser de oficina o con plan fuera de casa.</p></div>
<div data-view="w" hidden>{v_w}<p class="cap">Lo que marca la báscula cada día frente a tu tendencia (media centrada de 7 días). Por encima: agua del fin de semana.</p></div>
</div>
<div class="facts">
<div class="fact"><b>Días con movimiento: +{num(round((mv['act_hi'] or 0) - (mv['act_lo'] or 0), -1))} kcal activas</b><span>entre semana, {mv['n_hi']} días con {num(MOVE_STEPS)}+ pasos ({num(mv['act_hi'])} kcal) frente a {mv['n_lo']} tranquilos ({num(mv['act_lo'])})</span></div>
<div class="fact"><b>¿Comes distinto cuando te mueves?</b><span>{num(mv['kcal_hi'])} kcal los días con movimiento frente a {num(mv['kcal_lo'])}; fuera de pauta el {num(100 * (mv['off_hi'] or 0))} % frente al {num(100 * (mv['off_lo'] or 0))} %</span></div>
<div class="fact"><b>Oficina: aún no se sabe exacto</b><span>la app no registra qué días vas. Los pasos lo aproximan, pero también suben con planes o recados.</span></div>
</div></section>""")

    # ── simulador
    if sc and fm["avg_extra"]:
        cfg = dict(tdee=round(sc["tdee"]), pauta=round(sc["pauta"]), extra=round(fm["avg_extra"]),
                   now=round(sc["extra_now_week"] / fm["avg_extra"], 1), maint=round(sc["meals_maint"], 1),
                   kcalkg=KCAL_PER_KG)
        fmeals = fm["meals"]
        v_flex = chart_grouped([MEAL_LABEL[m["meal"]] for m in fmeals],
                               [("Día de pauta", "s1", [m["normal"] for m in fmeals], [f"{MEAL_LABEL[m['meal']]} en un día de pauta · {num(m['normal'])} kcal (mediana)" for m in fmeals]),
                                ("Flexible", "up", [m["flex"] for m in fmeals], [f"{MEAL_LABEL[m['meal']]} flexible · {num(m['flex'])} kcal de media · {m['n']} veces · {num(m['fat_pct'])} % de grasa" for m in fmeals])],
                               lambda v: num(v), w=600, label="kcal por comida: pauta frente a flexible")
        H.append(f"""<section><h2><span class="n">#</span>¿Qué pasaría si…?</h2>
<p class="lead">Un simulador con tus números reales: días de pauta a <b>{num(sc['pauta'])}</b> kcal, mantenimiento de <b>{num(round(sc['tdee'], -1))}</b> y comidas flexibles de <b>~{num(round(fm['avg_extra'], -1))}</b> kcal extra.
Mueve los controles o prueba un escenario.</p>
<div class="sim" id="sim" data-cfg='{esc(json.dumps(cfg))}'>
<div class="presets"><button data-m="0" data-x="{cfg['extra']}">Todo pauta</button><button data-m="{cfg['now']}" data-x="{cfg['extra']}" class="on">Mi semana actual</button>
<button data-m="{cfg['maint']}" data-x="{cfg['extra']}">Mantener</button><button data-m="7" data-x="{cfg['extra'] + 150}">Navidad (7 flexibles grandes)</button></div>
<div class="sim-grid"><div class="controls">
<label>Comidas flexibles por semana <output id="o-m"></output><input type="range" id="i-m" min="0" max="12" step="0.1" value="{cfg['now']}"></label>
<label>Extra de cada flexible <output id="o-x"></output><input type="range" id="i-x" min="150" max="1200" step="25" value="{cfg['extra']}"></label>
<p class="cap">«Comidas flexibles» incluye el equivalente de días saltados y fases: tu semana actual son ~{num(cfg['now'], 1)} a la semana.</p></div>
<div class="sim-out"><div class="big" id="o-kg">—</div><div class="lbl" id="o-lbl">kg por semana</div>
<div class="row"><div><b id="o-avg">—</b><span>kcal/día de media</span></div><div><b id="o-bal">—</b><span>frente a mantenimiento</span></div><div><b id="o-4w">—</b><span>en 4 semanas</span></div></div>
<div class="meter"><div class="meter-zero"></div><div class="meter-bar" id="o-bar"></div></div>
<div class="meter-lab"><span>bajar</span><span>mantener</span><span>subir</span></div></div></div></div>
<h3 style="margin-top:22px;font-size:16px">Cuánto te pasas en cada comida flexible</h3>
<p class="lead" style="margin-top:4px">La misma comida en un día de pauta (mediana) frente a cuando la marcas flexible.</p>
{v_flex}
<div class="legend"><span><i style="background:var(--s1)"></i>Día de pauta</span><span><i style="background:var(--up)"></i>Flexible</span></div>
</section>""")

    # ── calidad del exceso
    h_, g_ = eq.get("hidratos"), eq.get("grasa")
    if h_ and g_ and h_["n"] and g_["n"]:
        v_eq = chart_grouped(["Días 1–2 después", "Días 4–6 después"],
                             [("Exceso de hidratos", "s1", [h_["early"], h_["late"]], [f"Exceso de hidratos · {num(v, 2, sign=True)} kg · {h_['n']} días" for v in (h_["early"], h_["late"])]),
                              ("Exceso de grasa", "up", [g_["early"], g_["late"]], [f"Exceso de grasa · {num(v, 2, sign=True)} kg · {g_['n']} días" for v in (g_["early"], g_["late"])])],
                             lambda v: (num(v, 1, sign=True) + " kg") if v else "0", w=560, signed=True, label="cambio de peso según el tipo de exceso")
        H.append(f"""<section><h2><span class="n">#</span>¿Engorda distinto pasarse con arroz que con fritos?</h2>
<p class="lead">Días con 400 kcal o más sobre la pauta, separados por qué macro se pasó más: hidratos ({h_['n']} días, ~{num(round(h_['ex'], -1))} kcal de más) o grasa ({g_['n']} días, ~{num(round(g_['ex'], -1))}).
Báscula frente a los 5 días anteriores.</p>
<div class="grid2"><div>{v_eq}<div class="legend"><span><i style="background:var(--s1)"></i>Exceso de hidratos</span><span><i style="background:var(--up)"></i>Exceso de grasa</span></div></div>
<div class="facts" style="grid-template-columns:1fr;margin-top:0">
<div class="fact"><b>En tu báscula, prácticamente igual</b><span>a corto plazo ninguno deja huella: en los días 4–6 estás por debajo en los dos casos.</span></div>
<div class="fact"><b>Lo que cuenta es cuánto, no con qué</b><span>a igualdad de kcal, la grasa no engorda más en tus datos. Pero la comida grasa suma kcal más rápido: la misma raclette son muchas más kcal que un plato de arroz que llena igual.</span></div>
<div class="fact"><b>Límite</b><span>hablamos de báscula a una semana. Si cambia la grasa corporal lo dicen las MED, y eso va más lento.</span></div>
</div></div></section>""")


    # ── 1. energía
    w_first = next((r["ma7"] for r in rows if r["ma7"]), None)
    w_last = next((r["ma7"] for r in reversed(rows) if r["ma7"]), None)
    H.append(f"""<section><h2><span class="n">#</span>Tu balance de energía</h2>
<p class="lead">La báscula es la fuente de verdad del gasto: cruzando lo que comes con la pendiente del peso sale tu mantenimiento real.
Los puntos grises son cada pesaje (ruidosos por agua y glucógeno); la línea es la media de 7 días. Las franjas moradas son fases especiales y eventos; arriba se marcan los días de MED.</p>
{chart_weight(rows, evs, comp)}
<div class="legend"><span><i class="l" style="background:var(--s1)"></i>Media 7 días</span><span><i style="background:var(--line);opacity:.45;border-radius:50%"></i>Pesaje diario</span>
<span><i class="l" style="background:var(--special)"></i>Día de MED</span><span><i style="background:var(--band)"></i>Fase especial / evento</span></div>
<div class="facts">
<div class="fact"><b>{num(w_first, 1)} → {num(w_last, 1)} kg</b><span>media de 7 días, de principio a fin del periodo</span></div>
<div class="fact"><b>{num(m_all['kg_week'], 2, sign=True) if m_all else '—'} kg/semana</b><span>ritmo medio de todo el periodo ({num(m_all['intake']) if m_all else '—'} kcal/día)</span></div>
<div class="fact"><b>{num(round(mt['tdee'], -1)) if mt else '—'} kcal {confidence(mt['n_w'] if mt else 0)}</b><span>mantenimiento de las últimas {MAINT_WINDOW_DAYS // 7} semanas ({mt['n_w'] if mt else 0} pesajes)</span></div>
</div>
<h3 style="margin-top:22px;font-size:16px">Lo que comes cada semana</h3>
<p class="lead" style="margin-top:4px">Barras: ingesta media diaria de cada semana (moradas si incluyen una fase especial). La franja verde es tu mantenimiento estimado; la línea discontinua, la pauta.</p>
{chart_weekly(weeks, mt)}
<div class="legend"><span><i style="background:var(--s1)"></i>Semana normal</span><span><i style="background:var(--special)"></i>Con fase especial</span>
<span><i style="background:var(--maint)"></i>Mantenimiento estimado</span><span><i class="l" style="background:var(--ink);opacity:.7"></i>Pauta Regenera</span></div>
<details><summary>Ver la tabla semanal</summary><table><tr><th>Semana</th><th>kcal/día</th><th>Proteína g</th><th>Peso medio</th><th>Sueño h</th></tr>
{"".join(f"<tr><td>{fdate(w['start'])}{' ·  fase' if w['special'] else ''}</td><td>{num(w['kcal'])}</td><td>{num(w['prot'])}</td><td>{num(w['w'], 1)}</td><td>{num(w['sleep'], 1)}</td></tr>" for w in weeks)}
</table></details></section>""")

    # ── 2. días altos
    H.append(f"""<section><h2><span class="n">#</span>Qué pasa cuando comes mucho</h2>
<p class="lead">{len(hd['days'])} días por encima de {num(HIGH_DAY_KCAL)} kcal (media {num(hd['mean_kcal'])}). Cada barra es cuánto se separa la báscula,
de media, del peso de los 5 días anteriores.</p>
<div class="grid2"><div>{chart_high(hd) if hd['mean_by_day'] else '<p>Sin días altos todavía.</p>'}
<div class="legend"><span><i style="background:var(--up)"></i>Por encima de antes</span><span><i style="background:var(--down)"></i>Por debajo de antes</span></div></div>
<div><div class="facts" style="grid-template-columns:1fr">
<div class="fact"><b>El pico llega el día +{peak_k} ({num(peak_v, 1, sign=True)} kg de media)</b><span>en el peor caso, {num(max_single, 1, sign=True)} kg. Es agua y glucógeno, no grasa.</span></div>
<div class="fact"><b>{f'El día +{back_k} ya estás por debajo de donde empezaste' if back_k else 'Vuelta a tu peso en pocos días'}</b><span>la tendencia de fondo no se rompe</span></div>
<div class="fact"><b>{num((hd['mean_kcal'] - (mt['tdee'] if mt else 2350)) / KCAL_PER_KG, 2)} kg de grasa como máximo</b><span>lo que suponen ~{num(hd['mean_kcal'] - (mt['tdee'] if mt else 2350))} kcal por encima de tu mantenimiento</span></div>
<div class="fact"><b>Casi no compensas: {num(hd['kcal_after'])} kcal los dos días siguientes</b><span>frente a {num(hd['kcal_all'])} de media. Y aun así la tendencia sigue bajando.</span></div>
</div></div></div>
<details><summary>Ver los {len(hd['days'])} días altos</summary><table><tr><th>Día</th><th>kcal</th><th>+1</th><th>+2</th><th>+3</th><th>+4</th><th>+5</th></tr>
{"".join(f"<tr><td>{fdate(x['date'])}{' · ' + esc(x['phase']) if x['phase'] else ''}</td><td>{num(x['kcal'])}</td>" + "".join(f"<td>{num(v, 1, sign=True) if v is not None else '·'}</td>" for v in x['seq']) + "</tr>" for x in hd['days'])}
</table></details></section>""")

    # ── 3. eventos
    ev_cards = []
    for e in evs:
        peak = e["peak"]
        back = (f"vuelta en ~{e['back']} día{'s' if e['back'] != 1 else ''}" if e["back"] is not None and e["back"] > 0 else
                "sin rebote apreciable" if e["back"] is not None else
                ("sin vuelta clara aún" if e["complete"] else "faltan días para cerrar la ficha"))
        ev_cards.append(f"""<div class="card"><h3>{esc(e['name'])}</h3>
<div class="sub">{fdate(e['start'])}{' – ' + fdate(e['end']) if e['end'] != e['start'] else ''} · {e['length']} día{'s' if e['length'] > 1 else ''} ·
{num(e['kcal'])} kcal/día · pico {num(peak[1], 1, sign=True) if peak else '—'} kg · {back}</div>{chart_event(e)}</div>""")
    H.append(f"""<section><h2><span class="n">#</span>Tus fichas por contexto</h2>
<p class="lead">Cada ficha muestra la báscula frente a tu peso de antes (0) desde 3 días antes del evento hasta una semana después. La franja es el evento; los huecos son días sin pesaje.
Se detectan solas a partir de las fases y las notas de la app, más los eventos fijados (Navidad) cuando ya han pasado.</p>
<div class="grid3">{"".join(ev_cards) or '<p>Sin eventos todavía.</p>'}</div>
<h3 style="margin-top:22px;font-size:16px">Comparativa: qué hiciste distinto en cada uno</h3>
<p class="lead" style="margin-top:4px">«Actividad extra» = kcal activas por encima de tu normal (mediana del mes anterior), desde el evento hasta dos días después. «Balance neto» = exceso de comida en esa ventana menos esa actividad extra: cuanto más bajo, mejor gestionado. El reloj no es exacto, pero comparado contigo mismo sirve.</p>
<div class="tscroll"><table><tr><th>Evento</th><th>Días</th><th>kcal/día</th><th>Exceso</th><th>% HC</th><th>% grasa</th><th>Proteína</th><th>Actividad extra</th><th>Balance neto</th><th>Pico</th></tr>
{"".join(f"<tr><td>{esc(e['name'])} · {fdate(e['start'])}</td><td>{e['days']}</td><td>{num(e['kcal'])}</td><td>{num(e['excess'], 0, sign=True)}</td><td>{num(e['carb_pct'])}</td><td>{num(e['fat_pct'])}</td><td>{num(e['prot'])} g</td><td>{num(e['extra_act'], 0, sign=True) if e['extra_act'] is not None else '—'}</td><td><b>{num(round(e['excess_win'] - (e['extra_act'] or 0), -1), 0, sign=True)}</b></td><td>{num(e['peak'], 1, sign=True) if e['peak'] is not None else '—'} kg</td></tr>" for e in evd)}
</table></div></section>""")

    # ── 4. composición
    if comp:
        rest0 = c_start["w"] - c_start["fat"] - c_start["mus"]
        rest1 = c_last["w"] - c_last["fat"] - c_last["mus"]
        # ritmo de músculo en las últimas ~4 MED
        tail = comp[-5:]
        span_m = (d(tail[-1]["date"]) - d(tail[0]["date"])).days / 30.44
        mus_rate = (tail[-1]["mus"] - tail[0]["mus"]) / span_m if span_m else None
        fat_rate = (tail[-1]["fat"] - tail[0]["fat"]) / span_m if span_m else None
        rep = "".join(
            f"<tr><td>{esc(mk['name'])}</td><td>{fdate(es[0]['recordedOn'])} · {num(es[0]['value'])} {esc(mk['unit'])}</td><td>{fdate(es[-1]['recordedOn'])} · {num(es[-1]['value'])} {esc(mk['unit'])}</td></tr>"
            for mk, es in model["repeated"])
        H.append(f"""<section><h2><span class="n">#</span>Composición corporal</h2>
<p class="lead">Solo con la MED de Regenera (pliegues), que es la fuente que se compara consigo misma. La % de grasa de la báscula no se usa:
se mueve con la hidratación, no con la grasa.</p>
<div class="grid2"><div class="card"><h3>Grasa</h3><div class="sub">kg según la MED · eje ampliado</div>{chart_med(comp, 'fat', 'fat', 'Grasa')}</div>
<div class="card"><h3>Músculo</h3><div class="sub">kg según la MED · eje ampliado: toda la escala son ~2 kg</div>{chart_med(comp, 'mus', 'protein', 'Músculo')}</div></div>
<div class="facts">
<div class="fact"><b>Desde {fdate(c_start['date'])}: {num(c_last['w'] - c_start['w'], 1, sign=True)} kg</b><span>grasa {num(c_last['fat'] - c_start['fat'], 1, sign=True)} · músculo {num(c_last['mus'] - c_start['mus'], 1, sign=True)} · resto (agua, glucógeno…) {num(rest1 - rest0, 1, sign=True)} kg</span></div>
<div class="fact"><b>Últimos {round(span_m)} meses: grasa {num(fat_rate, 2, sign=True)} kg/mes</b><span>músculo {num(mus_rate, 2, sign=True)} kg/mes</span></div>
<div class="fact"><b>{num(c_last['pct'], 1)} % de grasa</b><span>era {num(c_start['pct'], 1)} % en {MESES[d(c_start['date']).month - 1]}</span></div>
</div>
<div class="callout warn"><h3>Para hablar con Regenera</h3><ul>
<li>Estás en un <b>{num(c_last['pct'], 1)} % de grasa</b> según la MED. El músculo baja a un ritmo de <b>{num(mus_rate, 2, sign=True)} kg/mes</b> mientras la fuerza se mantiene. ¿Es momento de pasar a mantenimiento o a un volumen controlado?</li>
<li>Comes de media <b>{num(mt['intake']) if mt else '—'} kcal</b> registradas frente a una pauta de {num(rows[-1]['target'])}: ¿ajustar la pauta a lo real o al revés?</li>
<li>Mantenimiento estimado por báscula: <b>~{num(round(mt['tdee'], -1)) if mt else '—'} kcal</b>. Es la base para fijar cualquier fase siguiente.</li></ul></div>
{f'<details><summary>Marcas repetidas (indicador de fuerza)</summary><table><tr><th>Marca</th><th>Primera</th><th>Última</th></tr>{rep}</table></details>' if rep else ''}
<details><summary>Ver la tabla de MED</summary><table><tr><th>Fecha</th><th>Peso</th><th>Grasa kg</th><th>% grasa</th><th>Músculo kg</th></tr>
{"".join(f"<tr><td>{fdate(c['date'], True)}</td><td>{num(c['w'], 1)}</td><td>{num(c['fat'], 1)}</td><td>{num(c['pct'], 1)}</td><td>{num(c['mus'], 1)}</td></tr>" for c in comp)}
</table></details></section>""")

    # ── 5. hábitos
    bl = hab["bloat"]
    H.append(f"""<section><h2><span class="n">#</span>Sueño, hinchazón y agua</h2>
<p class="lead">Datos para seguir los hábitos que estás trabajando. Aquí hay poca muestra: son pistas descriptivas, no conclusiones.</p>
<div class="card"><h3>Sueño {confidence(hab['sleep_n'])}</h3>
<div class="sub">{hab['sleep_n']} de {hab['sleep_total']} noches con reloj ({hab['sleep_partial']} a medias) · media {num(hab['sleep_mean'], 1)} h · {num(100 * hab['sleep_7'] if hab['sleep_7'] is not None else None)} % de noches con 7 h o más ·
cuenta el tiempo dormido (sin despertares), no el tiempo en la cama</div>
{chart_sleep(rows)}
<div class="legend"><span><i style="background:var(--sleep);opacity:.6;border-radius:50%"></i>Horas dormidas (una noche)</span><span><i style="border:1.5px solid var(--fat);border-radius:50%;background:none"></i>Noche a medias (&lt;{num(SLEEP_PARTIAL_H, 1)} h, fuera de la media)</span><span><i class="l" style="background:var(--ink);opacity:.75"></i>Media de 7 noches</span><span><i class="l" style="background:var(--protein)"></i>Referencia 7 h</span></div></div>
<div class="grid2" style="margin-top:14px">
<div class="card"><h3>Hinchazón y comida del día anterior</h3><div class="sub">kcal medias del día anterior, por nivel de hinchazón</div>
{chart_bloat(bl, 'kprev', lambda v: num(v), 'kcal del día anterior según la hinchazón')}</div>
<div class="card"><h3>Hinchazón y sueño</h3><div class="sub">horas dormidas esa noche, por nivel de hinchazón</div>
{chart_bloat([b for b in bl if b['n_sleep'] >= 3], 'sleep', lambda v: num(v, 1) + ' h', 'sueño según la hinchazón')}</div></div>
<p class="lead" style="margin-top:12px">Lo que se repite es la <b>comida del día anterior</b>: los días con hinchazón vienen de días más altos. El sueño, en cambio, apenas cambia entre niveles.</p>
<div class="facts">
<div class="fact"><b>{hab['bloat_n']} registros de hinchazón</b><span>el último, el {fdate(hab['last_bloat']) if hab['last_bloat'] else '—'}. Con más registros este bloque se volverá fiable.</span></div>
<div class="fact"><b>{hab['water_n']} días con agua registrada</b><span>{('el último, el ' + fdate(hab['water_last'])) if hab['water_last'] else 'todavía ninguno en el periodo'}</span></div>
</div></section>""")

    # ── 6. playbook
    tdee = round(mt["tdee"], -1) if mt else 2350
    H.append(f"""<section><h2><span class="n">#</span>Cómo usar esto: mantener sin compensar</h2>
<p class="lead">Lo que dicen tus propios datos, convertido en reglas sencillas para épocas como Navidad.</p>
<div class="callout"><ol>
<li><b>Días normales, como ahora (~{num(round(mt['intake'], -1)) if mt else '2.200'} kcal).</b> Estás ~{num(tdee - round(mt['intake'], -1)) if mt else '150'} kcal por debajo de tu mantenimiento ({num(tdee)}), así que tienes margen.</li>
<li><b>Días de celebración, sin compensar.</b> Ni el día de antes ni el de después: tu historial dice que la tendencia aguanta.</li>
<li><b>No mires la báscula los días +1 a +3.</b> El pico del día +{peak_k or 2} es agua. Un bloque de varios días puede marcar +2–3 kg y se va en una semana normal.</li>
<li><b>Juzga por la media de 7 días una semana después.</b> Si estás a menos de +0,5 kg de donde empezaste, ha sido un mantenimiento.</li>
</ol></div></section>""")

    # ── 7. límites
    H.append(f"""<section><h2><span class="n">#</span>Qué no se puede decir todavía</h2>
<div class="facts">
<div class="fact"><b>Cuánto comer en volumen</b><span>no hay ningún periodo en superávit. Un punto de partida razonable sería mantenimiento + 200–300 kcal, y las MED dirán si funciona.</span></div>
<div class="fact"><b>Sueño o comida frente a rendimiento</b><span>las marcas son casi todas puntuales; no hay serie para compararlas.</span></div>
<div class="fact"><b>Por qué te hinchas</b><span>apunta a lo que comes el día anterior, pero hay pocos registros y no se sabe el tipo de comida (sal, alcohol, volumen). Con más registros se podrá afinar.</span></div>
</div>
<details><summary>Método</summary><p class="lead" style="margin-top:8px">Mantenimiento = ingesta media − pendiente de la recta de regresión del peso × {num(KCAL_PER_KG)} kcal/kg, con margen de ±2 errores estándar de la pendiente.
Está expresado en kcal tal como se registran en la app: un sesgo constante en las estimaciones queda absorbido. «Día alto» = día con {num(HIGH_DAY_KCAL)} kcal o más; la referencia es la media de los 5 días anteriores con pesaje.
Peso del día = el de Apple Health si existe, si no el manual. Generado con <code>analysis/perfil/generar.py</code>.</p></details></section>""")

    # numeración y navegación automáticas
    body = "".join(H)
    import re as _re
    titles = []

    def _num(m):
        titles.append(m.group(1))
        k = len(titles)
        return f'<section id="s{k}"><h2><span class="n">{k}</span>{m.group(1)}</h2>'
    body = _re.sub(r'<section><h2><span class="n">#</span>(.*?)</h2>', _num, body)
    short = {"Lo que no se ve a simple vista": "Hallazgos", "Tus días de un vistazo": "Calendario", "Tu semana": "Semana",
             "¿Qué pasaría si…?": "Simulador", "¿Engorda distinto pasarse con arroz que con fritos?": "Tipo de exceso",
             "Tu balance de energía": "Energía", "Qué pasa cuando comes mucho": "Días altos", "Tus fichas por contexto": "Eventos",
             "Composición corporal": "Composición", "Sueño, hinchazón y agua": "Hábitos",
             "Cómo usar esto: mantener sin compensar": "Cómo usarlo", "Qué no se puede decir todavía": "Límites"}
    nav = '<nav class="topnav">' + "".join(f'<a href="#s{k}">{esc(short.get(_re.sub("<.*?>", "", t), t))}</a>' for k, t in enumerate(titles, 1)) + "</nav>"
    body = body.replace("<!--NAV-->", nav, 1)
    H = [body]
    H.append(f'<div class="foot">Fuelboard · perfil generado a partir del export del {fdate(model["exported"], True)} · el sistema informa, el nutricionista decide</div></div><script>{JS}</script></body></html>')
    return "".join(H), summary


def main():
    if len(sys.argv) < 2:
        sys.exit("Uso: python3 -I analysis/perfil/generar.py <fuelboard-export.json>")
    model = load(sys.argv[1])
    here = os.path.dirname(os.path.abspath(__file__))
    out = os.path.join(here, "out")
    os.makedirs(out, exist_ok=True)
    prev = None
    olds = sorted(glob.glob(os.path.join(out, "perfil-*.summary.json")))
    olds = [p for p in olds if os.path.basename(p) < f"perfil-{model['exported']}"]
    if olds:
        prev = json.load(open(olds[-1]))
    page, summary = build(model, prev)
    base = os.path.join(out, f"perfil-{model['exported']}")
    open(base + ".html", "w").write(page)
    json.dump(summary, open(base + ".summary.json", "w"), ensure_ascii=False, indent=1)
    print(base + ".html")


if __name__ == "__main__":
    main()
