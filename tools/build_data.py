"""Convert the Violence Project workbook into js/data.js.

    pip install -r tools/requirements.txt
    python tools/build_data.py            # uses the only .xlsx in the project root
    python tools/build_data.py other.xlsx

The site never reads the workbook itself; re-run this whenever it changes.
Anything the script had to repair or could not trust is printed at the end.
"""
import collections
import csv
import datetime as dt
import json
import re
import sys
from pathlib import Path

import openpyxl

ROOT = Path(__file__).resolve().parent.parent
NONE = "No evidence"        # the workbook's "No evidence of"
BLANK = "Not recorded"      # an empty cell in a coded column
MONTHS = ["January", "February", "March", "April", "May", "June", "July",
          "August", "September", "October", "November", "December"]
DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]
BANDS = [(18, "Under 18"), (25, "18–24"), (35, "25–34"), (45, "35–44"),
         (55, "45–54"), (65, "55–64"), (999, "65+")]
REGIONS = {
    "Northeast": "CT ME MA NH RI VT NJ NY PA",
    "Midwest": "IL IN MI OH WI IA KS MN MO NE ND SD",
    "South": "DE FL GA MD NC SC VA DC WV AL KY MS TN AR LA OK TX",
    "West": "AZ CO ID MT NV NM UT WY AK CA HI OR WA",
}
REGION_OF = {s: r for r, states in REGIONS.items() for s in states.split()}

# (key, workbook header, label, type, section)
# type: cat = coded value, flag = Yes / No evidence, num = number, text = prose
EVENT = [
    ("time", "Time Homicide Occurred", "Exact time", "text", "When"),
    ("timeOfDay", "Time of Day", "Time of day", "cat", "When"),
    ("name", "House of Worship Name", "House of worship", "text", "Place"),
    ("address", "Address", "Address", "text", "Place"),
    ("city", "City", "City", "cat", "Place"),
    ("state", "State", "State", "cat", "Place"),
    ("zip", "Zip code", "Zip code", "text", "Place"),
    ("density", "Density", "Area type", "cat", "Place"),
    ("religion", "Religion/Group Served", "Religion served", "cat", "Place"),
    ("employees", "Number of Employees at Site", "Employees at site", "cat", "Place"),
    ("access", "Accessibility to Public", "Public access", "cat", "Place"),
    ("gunFree", "Gun Free Zone?", "Gun-free zone", "flag", "Place"),
    ("security", "Security Systems", "Security systems", "text", "Place"),
    ("lockdown", "Lockdown?", "Lockdown", "flag", "Incident"),
    ("entry", "How Perpetrator Accessed", "How perpetrator got in", "cat", "Incident"),
    ("armedOnScene", "Armed Person on Scene?", "Armed person on scene", "flag", "Incident"),
    ("location", "Location of Homicide", "Inside or outside", "cat", "Incident"),
    ("locationDetail", "Location of Homicide Specify", "Exact location", "text", "Incident"),
    ("killed", "Number of Victims Killed", "Victims killed", "num", "Incident"),
    ("injured", "Number of Victims Injured", "Victims injured", "num", "Incident"),
    ("shotInjured", "Number of Shooting Injuries", "Shooting injuries", "num", "Incident"),
    ("otherInjured", "Number of Other Injuries", "Other injuries", "num", "Incident"),
    ("hostages", "Hostages?", "Hostages taken", "flag", "Incident"),
    ("weapon", "Weapon Used", "Weapon", "cat", "Weapon"),
    ("weaponSource", "How Weapon was Obtained", "How weapon was obtained", "cat", "Weapon"),
    ("weaponWhen", "When was Weapon Obtained?", "When weapon was obtained", "cat", "Weapon"),
    ("otherWeapons", "Other Weapons", "Other weapons", "text", "Weapon"),
    ("preplanned", "Preplanned?", "Preplanned", "flag", "Circumstances"),
    ("planning", "Degree of Planning", "Degree of planning", "text", "Circumstances"),
    ("inspired", "Inspired by or Studied Other Perpetrators", "Studied other perpetrators", "flag", "Circumstances"),
    ("inspiredDetail", "Inspired by or Studied Other Perpetrators Specify", "Studied other perpetrators: details", "text", "Circumstances"),
    ("otherHomicide", "Connected to Another Homicide?", "Connected to another homicide", "flag", "Circumstances"),
    ("otherHomicideDetail", "Connected to Another Homicide Specify", "Connected homicide: details", "text", "Circumstances"),
    ("activeShooter", "Active Shooter?", "Active shooter", "flag", "Circumstances"),
    ("gang", "Gang/Group Related", "Gang or group related", "flag", "Circumstances"),
    ("driveBy", "Drive by?", "Drive-by", "flag", "Circumstances"),
    ("domestic", "Domestic?", "Domestic", "flag", "Circumstances"),
    ("situation", "Situation", "Situation", "cat", "Circumstances"),
    ("outcome", "On Scene Outcome", "On-scene outcome", "cat", "Outcome"),
    ("conviction", "Conviction Outcome", "Convictions", "text", "Outcome"),
    ("summary", "Short Summary", "Summary", "text", "Narrative"),
    ("description", "Full Description", "Full description", "text", "Narrative"),
]
P = "Perpetrator"
H, M, S = "Perpetrator history", "Perpetrator mindset", "Perpetrator stressors"
B = "Perpetrator beliefs"
PERP = [
    ("perpName", "Perpetrator Name", "Perpetrator name", "text", P),
    ("perpGender", "Gender", "Perpetrator gender", "cat", P),
    ("perpAge", "Age", "Perpetrator age", "num", P),
    ("perpRace", "Race", "Perpetrator race", "cat", P),
    ("perpAffiliation", "Affiliation to House of Worship", "Perpetrator affiliation", "cat", P),
    ("secondPerp", "2nd Perpetrator?", "Second perpetrator", "flag", P),
    ("secondPerpDetail", "2nd Perpetrator Details", "Second perpetrator: details", "text", P),
    ("military", "Served in the Military?", "Served in the military", "flag", H),
    ("criminal", "Criminal History?", "Criminal history", "flag", H),
    ("criminalDetail", "Criminal History Details", "Criminal history: details", "text", H),
    ("violence", "History of Violence?", "History of violence", "flag", H),
    ("violenceDetail", "History of Violence Details", "History of violence: details", "text", H),
    ("trauma", "Trauma History?", "Trauma history", "flag", H),
    ("traumaDetail", "Trauma History Details", "Trauma history: details", "text", H),
    ("substance", "Substance Use?", "Substance use", "flag", H),
    ("substanceDetail", "Substance Use Details", "Substance use: details", "text", H),
    ("drugHistory", "History of Drug Use", "History of drug use", "flag", H),
    ("onDrugs", "On Drugs During the Homicide", "On drugs during the homicide", "flag", H),
    ("alcoholHistory", "History of Alcohol Abuse", "History of alcohol abuse", "flag", H),
    ("intoxicated", "Intoxicated During the Homicide", "Intoxicated during the homicide", "flag", H),
    ("mentalHealth", "Mental Health History?", "Mental health history", "flag", H),
    ("mentalHealthDetail", "Mental Health History Details", "Mental health history: details", "text", H),
    ("hospitalized", "Previous Hospitalization?", "Previous hospitalization", "flag", H),
    ("counseling", "Previous Counseling?", "Previous counseling", "flag", H),
    ("dxAnxiety", "Diagnosis: Anxiety", "Diagnosis: anxiety", "flag", H),
    ("dxDepression", "Diagnosis: Depression", "Diagnosis: depression", "flag", H),
    ("dxPtsd", "Diagnosis: PTSD", "Diagnosis: PTSD", "flag", H),
    ("dxBipolar", "Diagnosis: Bipolar", "Diagnosis: bipolar", "flag", H),
    ("dxSchizophrenia", "Diagnosis: Schizophrenia", "Diagnosis: schizophrenia", "flag", H),
    ("dxAutism", "Diagnosis: Autism", "Diagnosis: autism", "flag", H),
    ("dxOther", "Diagnosed with Other Disorder", "Diagnosis: other disorder", "flag", H),
    ("dxOtherDetail", "Specify Other Disorder", "Other disorder: details", "text", H),
    ("medication", "Prescribed Medications?", "Prescribed medications", "flag", H),
    ("suicidality", "Suicidality?", "Suicidality", "flag", M),
    ("suicidalityDetail", "Suicidality Details", "Suicidality: details", "text", M),
    ("priorAttempt", "Previous Attempt", "Previous suicide attempt", "flag", M),
    ("priorSuicidal", "Previously Expressed Suicidality", "Previously expressed suicidality", "flag", M),
    ("attemptedSuicide", "Attempted Suicide After Homicide", "Attempted suicide after homicide", "flag", M),
    ("suicide", "Committed Suicide", "Died by suicide", "flag", M),
    ("legacy", "Legacy Token?", "Legacy token (note, manifesto)", "flag", M),
    ("legacyDetail", "Legacy Token Details", "Legacy token: details", "text", M),
    ("leakage", "Leakage?", "Leaked plans beforehand", "flag", M),
    ("leakageDetail", "Leakage Details", "Leaked plans: details", "text", M),
    ("leakPerson", "In Person Leakage", "Leaked in person", "flag", M),
    ("leakOnline", "Online Leakage", "Leaked online", "flag", M),
    ("leakWriting", "In Writing Leakage", "Leaked in writing", "flag", M),
    ("leakTo", "Leakage to Who", "Leaked to whom", "text", M),
    ("crisis", "Signs of a Crisis?", "Signs of a crisis", "flag", M),
    ("crisisDetail", "Signs of a Crisis Details", "Signs of a crisis: details", "text", M),
    ("warning", "Warning Signs?", "Warning signs", "flag", M),
    ("warningDetail", "Warning Signs Details", "Warning signs: details", "text", M),
    ("aggression", "Increased Aggression", "Increased aggression", "flag", M),
    ("hopeless", "Expressed Hopelessness / Despair", "Expressed hopelessness or despair", "flag", M),
    ("weaponFascination", "Weapon Fascination", "Weapon fascination", "flag", M),
    ("isolation", "Increased Withdrawal / Isolation", "Increased withdrawal or isolation", "flag", M),
    ("paranoia", "Increased Paranoia / Perceived Persecution", "Increased paranoia or perceived persecution", "flag", M),
    ("stressors", "Current Stressors?", "Current stressors", "flag", S),
    ("stressorsDetail", "Current Stressor Details", "Current stressors: details", "text", S),
    ("stSituational", "Stressor: Situational", "Stressor: situational", "flag", S),
    ("stRelationship", "Stressor: Relationship", "Stressor: relationship", "flag", S),
    ("stFamily", "Stressor: Family", "Stressor: family", "flag", S),
    ("stFriendship", "Stressor: Friendship", "Stressor: friendship", "flag", S),
    ("stFinancial", "Stressor: Financial", "Stressor: financial", "flag", S),
    ("stMental", "Stressor: Mental Health", "Stressor: mental health", "flag", S),
    ("stLegal", "Stressor: Legal", "Stressor: legal", "flag", S),
    ("stWork", "Stressor: Work/School Performance", "Stressor: work or school", "flag", S),
    ("stHealth", "Stressor: Health", "Stressor: health", "flag", S),
    ("political", "Political Affiliation?", "Political affiliation", "flag", B),
    ("politicalDetail", "Political Affiliation Details", "Political affiliation: details", "text", B),
    ("religious", "Religious Affiliation?", "Religious affiliation", "flag", B),
    ("religiousDetail", "Religious Affiliation Details", "Religious affiliation: details", "text", B),
    ("radicalized", "Radicalization?", "Radicalization", "flag", B),
    ("radicalizedDetail", "Radicalization Details", "Radicalization: details", "text", B),
    ("ideological", "Ideological?", "Ideological", "flag", B),
    ("ideologicalDetail", "Ideological Details", "Ideology: details", "text", B),
]
V = "Victims"
VICTIM = [
    ("vicName", "Victim Name", "Victim name", "text", V),
    ("vicGender", "Gender", "Victim gender", "cat", V),
    ("vicAge", "Age", "Victim age", "num", V),
    ("vicRace", "Race", "Victim race", "cat", V),
    ("vicAffiliation", "Affiliation to House of Worship", "Victim affiliation", "cat", V),
    ("vicRelationship", "Relationship to Perpetrator", "Victim's relationship to perpetrator", "cat", V),
    ("vicLocation", "Location Type", "Where victim was found", "cat", V),
]
# (key, label, section, level, order)
DERIVED = [
    ("year", "Year", "When", "case", None),
    ("month", "Month", "When", "case", MONTHS),
    ("weekday", "Day of week", "When", "case", DAYS[6:] + DAYS[:6]),
    ("region", "Region", "Place", "case", None),
    ("perpAgeBand", "Perpetrator age group", P, "case", [b for _, b in BANDS]),
    ("vicAgeBand", "Victim age group", V, "victim", [b for _, b in BANDS]),
]
ORDER = {
    "timeOfDay": ["Morning", "Afternoon", "Evening", "Night"],
    "employees": ["0-10", "11-50", "51-150", "151+"],
    "density": ["Urban", "Suburban", "Rural"],
    "weaponWhen": ["0 - 6 months prior", "1 - 3 years prior", "3 - 5 years prior", "5+ years prior", "N/A"],
}

# Cases set aside by the site's "Hide cases not tied to the house of worship" switch.
INCIDENTAL = ROOT / "tools" / "incidental_cases.csv"
REASONS = {"location", "elsewhere", "unsolved"}

notes = []


def norm(s):
    return re.sub(r"\s+", " ", str(s or "")).strip()


def key_of(s):
    return re.sub(r"[^a-z0-9]", "", str(s or "").lower())


def number(v):
    if isinstance(v, (int, float)):
        return int(v) if float(v).is_integer() else v
    return None


def band(age):
    return "Unknown" if age is None else next(label for top, label in BANDS if age < top)


def prose(v):
    if v is None:
        return None
    if isinstance(v, dt.time):
        return v.strftime("%I:%M %p").lstrip("0")
    s = str(v).replace("\r", "").replace("\u00a0", " ")
    s = re.sub(r"[ \t]+", " ", s)
    s = re.sub(r"\n{3,}", "\n\n", s).strip()
    return s or None


def coded(v, kind):
    s = norm(v)
    if s == "No evidence of":
        s = NONE
    if not s:
        return BLANK
    return s


def coord(v):
    m = re.search(r"-?\d+(?:\.\d+)?", str(v or ""))
    return round(float(m.group()), 5) if m else None


def sources(cell):
    """Article cells mix bare URLs, link titles and one real hyperlink."""
    raw = prose(cell.value) or ""
    out, seen = [], set()

    def add(url, title=None):
        url = url.strip().rstrip(",;")
        if re.match(r"https?://", url) and url not in seen:
            seen.add(url)
            out.append({"url": url, **({"title": title} if title else {})})

    rest = norm(re.sub(r"\s,(?=\s|$)", " ", re.sub(r"https?://\S+", " ", raw))).strip(" ,")
    link = cell.hyperlink.target if cell.hyperlink else None
    if link:
        add(link, rest if rest and rest != "dist.pdf" else None)
    for url in re.findall(r"https?://\S+", raw):
        add(url)
    if not out and rest:
        out.append({"title": rest})
    return out


def read(ws, spec):
    headers = {}
    for c in ws[1]:
        if c.value:
            headers.setdefault(key_of(c.value), c.column - 1)
    missing = [h for _, h, *_ in spec if key_of(h) not in headers]
    if missing:
        sys.exit(f"{ws.title}: missing columns {missing}. Update the field list in this script.")
    cols = [(k, headers[key_of(h)], t) for k, h, _, t, _ in spec]
    for row in ws.iter_rows(min_row=2):
        if row[0].value is None:
            continue
        rec = {}
        for k, i, t in cols:
            v = row[i].value
            if t == "num":
                rec[k] = number(v)
            elif t == "text":
                rec[k] = prose(v)
            else:
                rec[k] = coded(v, t)
        yield int(row[0].value), row, headers, rec


def main():
    if len(sys.argv) > 1:
        src = Path(sys.argv[1])
    else:
        found = [p for p in ROOT.glob("*.xlsx") if not p.name.startswith("~$")]
        if len(found) != 1:
            sys.exit(f"Expected one .xlsx in {ROOT}, found {len(found)}. Pass the path explicitly.")
        src = found[0]
    wb = openpyxl.load_workbook(src, data_only=True)

    cases = {}
    for cid, row, h, rec in read(wb["Event"], EVENT):
        date = row[h["fulldate"]].value
        day, month = number(row[h["day"]].value), number(row[h["month"]].value)
        exact = day is not None
        if exact and (day, month) != (date.day, date.month):
            notes.append(f"case {cid}: Month/Day columns say {month}/{day} but Full Date is {date:%Y-%m-%d}; used Full Date")
        if not exact:
            notes.append(f"case {cid}: no day recorded; shown as {date:%B %Y}")
        z = row[h["zipcode"]].value
        rec["zip"] = str(int(float(z))).zfill(5) if z else None
        lat, lon = coord(row[h["latitude"]].value), coord(row[h["longitude"]].value)
        rec.update(id=cid, date=f"{date:%Y-%m-%d}" if exact else f"{date:%Y-%m}",
                   year=date.year, month=MONTHS[date.month - 1],
                   weekday=DAYS[date.weekday()] if exact else BLANK,
                   region=REGION_OF[rec["state"]], victims=[],
                   sources=sources(row[h["articles"]]))
        if lat is not None and lon is not None:
            rec["lat"], rec["lon"] = lat, lon
        cases[cid] = rec

    for cid, _, _, rec in read(wb["Perpetrators"], PERP):
        cases[cid].update(rec, perpAgeBand=band(rec["perpAge"]))

    for cid, row, h, rec in read(wb["Victims"], VICTIM):
        raw = row[h["age"]].value
        if isinstance(raw, str) and norm(raw) != "Unknown":
            rec["vicAge"], rec["vicAgeText"] = 0, norm(raw)   # "11 months", "Unborn"
        rec["vicAgeBand"] = band(rec["vicAge"])
        cases[cid]["victims"].append(rec)

    for c in cases.values():
        if c["killed"] != len(c["victims"]):
            notes.append(f"case {c['id']}: {c['killed']} killed but {len(c['victims'])} victim rows")
        if c["injured"] != c["shotInjured"] + c["otherInjured"]:
            notes.append(f"case {c['id']}: injuries {c['injured']} != shooting {c['shotInjured']} + other {c['otherInjured']}")
        if "lat" not in c:
            notes.append(f"case {c['id']}: no coordinates")

    # The list was made by reading each case, so check it still points at the same ones.
    with INCIDENTAL.open(encoding="utf-8-sig", newline="") as fh:
        for row in csv.DictReader(fh):
            cid, reason = int(row["id"]), row["reason"].strip()
            if reason not in REASONS:
                sys.exit(f"{INCIDENTAL.name}: case {cid} has reason {reason!r}; use one of {sorted(REASONS)}")
            if cid not in cases or norm(cases[cid]["name"]) != norm(row["name"]):
                sys.exit(f"{INCIDENTAL.name}: case {cid} is not {row['name']!r} in this workbook. Were cases renumbered?")
            cases[cid]["incidental"] = reason

    # Codebook definitions, by tab
    help_ = collections.defaultdict(dict)
    tab = None
    for name, desc, *_ in wb["Codebook"].iter_rows(values_only=True):
        n = norm(name)
        if n.endswith(" TAB"):
            tab = n.split()[0]
        elif tab and norm(desc):
            help_[tab][key_of(n)] = norm(desc)

    fields = []
    for tabname, spec, level in (("EVENT", EVENT, "case"), ("PERPETRATORS", PERP, "case"), ("VICTIMS", VICTIM, "victim")):
        for k, header, label, t, section in spec:
            f = {"key": k, "label": label, "type": t, "section": section, "level": level}
            if k in ORDER:
                f["order"] = ORDER[k]
            d = help_[tabname].get(key_of(header))
            if d and not d.startswith("Based on"):
                f["help"] = d
            fields.append(f)
    for k, label, section, level, order in DERIVED:
        f = {"key": k, "label": label, "type": "num" if k == "year" else "cat", "section": section, "level": level}
        if order:
            f["order"] = order
        if k == "region":
            f["help"] = "US Census Bureau region, added from the state."
        fields.append(f)

    # Keep the payload small: absent flag means NONE, absent anything else means empty.
    flags = {f["key"] for f in fields if f["type"] == "flag"}

    def slim(rec):
        return {k: v for k, v in rec.items() if v is not None and not (k in flags and v == NONE)}

    rows = []
    for c in cases.values():
        c = slim(c)
        c["victims"] = [slim(v) for v in c["victims"]]
        rows.append(c)

    payload = {"source": src.stem, "built": dt.date.today().isoformat(), "fields": fields, "cases": rows}
    text = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    out = ROOT / "js" / "data.js"
    out.write_text("// Generated by tools/build_data.py. Do not edit.\nglobalThis.CASE_DATA = " + text + ";\n",
                   encoding="utf-8", newline="\n")
    print(f"{len(rows)} cases, {sum(len(c['victims']) for c in rows)} victims -> {out.relative_to(ROOT)} ({out.stat().st_size // 1024} KB)")
    for n in notes:
        print(" -", n)


if __name__ == "__main__":
    main()
