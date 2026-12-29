// Plain-English questions -> a query spec, with no model and no network.
//
// parse("which states had the most stabbings since 2015") returns
//   { intent, filters, measure, group, dir, limit, chart, listSort, base, ignored, corrected }
// The same filters and measures the rest of the app uses, so the UI can show
// exactly how a question was read. An LLM could later replace parse() by
// returning this same object.
//
// How it works: split into words, claim the longest known phrases first, then settle
// whether each person word ("white", "pastor", "under 18") describes the victim or the
// perpetrator from the words around it. Words nobody claims become a text search.
(function () {
  const STATES = {
    AL: "Alabama",
    AK: "Alaska",
    AZ: "Arizona",
    AR: "Arkansas",
    CA: "California",
    CO: "Colorado",
    CT: "Connecticut",
    DE: "Delaware",
    DC: "District of Columbia",
    FL: "Florida",
    GA: "Georgia",
    HI: "Hawaii",
    ID: "Idaho",
    IL: "Illinois",
    IN: "Indiana",
    IA: "Iowa",
    KS: "Kansas",
    KY: "Kentucky",
    LA: "Louisiana",
    ME: "Maine",
    MD: "Maryland",
    MA: "Massachusetts",
    MI: "Michigan",
    MN: "Minnesota",
    MS: "Mississippi",
    MO: "Missouri",
    MT: "Montana",
    NE: "Nebraska",
    NV: "Nevada",
    NH: "New Hampshire",
    NJ: "New Jersey",
    NM: "New Mexico",
    NY: "New York",
    NC: "North Carolina",
    ND: "North Dakota",
    OH: "Ohio",
    OK: "Oklahoma",
    OR: "Oregon",
    PA: "Pennsylvania",
    RI: "Rhode Island",
    SC: "South Carolina",
    SD: "South Dakota",
    TN: "Tennessee",
    TX: "Texas",
    UT: "Utah",
    VT: "Vermont",
    VA: "Virginia",
    WA: "Washington",
    WV: "West Virginia",
    WI: "Wisconsin",
    WY: "Wyoming",
  };

  const GUNS = [
    "Firearm (Unknown)",
    "Handgun",
    "Shotgun",
    "Assault Weapon",
    "Rifle",
  ];
  const list = (s) => s.split("|");

  // phrase|phrase -> filter(s). A key starting with "@" is a person attribute that
  // resolves to vic* or perp*.
  const VALUE_PHRASES = [
    [
      "shooting|shootings|shot|shot dead|gun|guns|firearm|firearms|gun violence|gunfire|gunshot|gunned down",
      "weapon",
      GUNS,
    ],
    [
      "handgun|handguns|pistol|pistols|revolver|revolvers",
      "weapon",
      ["Handgun"],
    ],
    ["shotgun|shotguns", "weapon", ["Shotgun"]],
    ["rifle|rifles", "weapon", ["Rifle", "Assault Weapon"]],
    [
      "assault weapon|assault weapons|assault rifle|assault rifles|ar-15|ar15|semiautomatic rifle|semi-automatic rifle",
      "weapon",
      ["Assault Weapon"],
    ],
    [
      "knife|knives|stabbing|stabbings|stabbed|stabbed to death|knifed|machete|blade|slashed",
      "weapon",
      ["Knife or Cutting Instrument"],
    ],
    [
      "blunt object|blunt objects|bludgeoned|bludgeoning|hammer|baseball bat",
      "weapon",
      ["Blunt Object"],
    ],
    [
      "beaten|beating|beatings|beaten to death|fists|hands|bare hands|strangled|strangulation|strangling|choked|unarmed",
      "weapon",
      ["Hands, Fists, Feet, Etc"],
    ],
    [
      "vehicle|vehicles|car|cars|truck|run over|ran over|rammed",
      "weapon",
      ["Vehicle"],
    ],

    [
      "domestic|domestic violence|domestic dispute|domestic disputes|domestic abuse|family violence",
      "domestic",
      ["Yes"],
    ],
    ["robbery|robberies|robbed|burglary|theft", "situation", ["Robbery"]],
    ["retaliation|revenge|retaliatory|vengeance", "situation", ["Retaliation"]],
    [
      "dispute|disputes|argument|arguments|escalation|fight|fights|altercation",
      "situation",
      ["Escalation of a Dispute"],
    ],
    [
      "drug related|drug-related|drug deal|drug deals|drugs",
      "situation",
      ["Drug Related"],
    ],
    [
      "ideological|ideology|hate crime|hate crimes|hate|terrorism|terrorist|terrorist attack|terror|extremist|extremism",
      "situation",
      ["Ideological"],
    ],
    ["sexual|sexual assault|rape|sexually motivated", "situation", ["Sexual"]],
    [
      "accident|accidents|accidental|negligence|accidentally",
      "situation",
      ["Accident/Negligence"],
    ],
    [
      "unknown motive|motive unknown|no known motive|unclear motive",
      "situation",
      ["Unknown"],
    ],

    ["mosque|mosques|islam|islamic|muslim|muslims", "religion", ["Islam"]],
    ["synagogue|synagogues|jewish|judaism|jews", "religion", ["Judaism"]],
    ["sikh|sikhs|sikhism|gurdwara|gurdwaras", "religion", ["Sikhism"]],
    ["christian|christians|christianity", "religion", ["Christianity"]],

    ["urban|inner city", "density", ["Urban"]],
    ["suburban|suburb|suburbs|suburbia", "density", ["Suburban"]],
    ["rural|countryside", "density", ["Rural"]],
    ["the south|southern|in south|south", "region", ["South"]],
    [
      "the northeast|northeast|northeastern|the north east",
      "region",
      ["Northeast"],
    ],
    ["the midwest|midwest|midwestern", "region", ["Midwest"]],
    ["the west|western|west coast|out west", "region", ["West"]],

    ["morning|mornings", "timeOfDay", ["Morning"]],
    ["afternoon|afternoons", "timeOfDay", ["Afternoon"]],
    ["evening|evenings", "timeOfDay", ["Evening"]],
    ["night|nights|nighttime|at night|overnight", "timeOfDay", ["Night"]],
    ["weekend|weekends", "weekday", ["Saturday", "Sunday"]],
    [
      "weekday|weekdays",
      "weekday",
      ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"],
    ],
    ["spring|springtime", "month", ["March", "April", "May"]],
    ["summer|summertime", "month", ["June", "July", "August"]],
    ["autumn|the fall|in fall", "month", ["September", "October", "November"]],
    ["winter|wintertime", "month", ["December", "January", "February"]],

    ["inside|indoors|indoor", "location", ["Inside", "Both"]],
    ["outside|outdoors|outdoor", "location", ["Outside", "Both"]],
    ["parking lot|parking lots|car park", "vicLocation", ["Parking Lot"]],
    ["in the street|on the street", "vicLocation", ["Street"]],

    [
      "active shooter|active shooters|active shooter event|active shooter events",
      "activeShooter",
      ["Yes"],
    ],
    ["gang|gangs|gang related|gang-related|gang violence", "gang", ["Yes"]],
    [
      "drive by|drive-by|drive bys|drive-bys|drive by shooting|drive by shootings|drive-by shooting|drive-by shootings",
      "driveBy",
      ["Yes"],
    ],
    [
      "hostage|hostages|hostages taken|hostage situation|hostage situations",
      "hostages",
      ["Yes"],
    ],
    ["lockdown|locked down|lockdowns", "lockdown", ["Yes"]],
    [
      "gun free zone|gun-free zone|gun free zones|gun-free zones|gun free|gun-free",
      "gunFree",
      ["Yes"],
    ],
    [
      "armed guard|armed guards|armed security|armed bystander|armed person on scene|good guy with a gun",
      "armedOnScene",
      ["Yes"],
    ],
    [
      "preplanned|pre-planned|planned|premeditated|premeditation",
      "preplanned",
      ["Yes"],
    ],
    ["unplanned|spontaneous", "preplanned", ["No evidence"]],
    ["copycat|copycats", "inspired", ["Yes"]],

    [
      "escaped|got away|never caught|not caught|unsolved|at large",
      "outcome",
      ["Escaped"],
    ],
    [
      "killed themselves|killed themself|killed himself|killed herself|killed self|murder suicide|murder-suicide|murder suicides|murder-suicides|suicide|suicides|died by suicide|committed suicide|took their own life",
      "suicide",
      ["Yes"],
    ],
    [
      "killed by police|shot by police|police killed",
      "outcome",
      ["Killed by Police"],
    ],
    [
      "arrested on scene|arrested at the scene|arrested on the scene",
      "outcome",
      ["Arrested on Scene"],
    ],
    ["fled|later arrested|arrested later", "outcome", ["Fled, Later Arrested"]],
    [
      "arrested|caught|apprehended",
      "outcome",
      ["Fled, Later Arrested", "Arrested on Scene"],
    ],
    ["not charged|never charged", "outcome", ["Not Charged"]],

    [
      "stolen gun|stolen guns|stolen weapon|stolen weapons|stolen",
      "weaponSource",
      ["Stolen"],
    ],
    [
      "legally purchased|purchased legally|legally obtained|legally bought|legally|legal gun|legal guns",
      "weaponSource",
      ["Purchased Legally"],
    ],
    [
      "illegally purchased|purchased illegally|illegally obtained|illegally|illegal gun|illegal guns",
      "weaponSource",
      ["Purchased Illegally"],
    ],

    [
      "military|veteran|veterans|army|marine|marines|served in the military|military service",
      "military",
      ["Yes"],
    ],
    [
      "criminal history|criminal histories|criminal record|criminal records|prior convictions|prior arrests|prior record|ex-con|ex-convict",
      "criminal",
      ["Yes"],
    ],
    [
      "history of violence|violent history|violent past|violent histories",
      "violence",
      ["Yes"],
    ],
    [
      "trauma|traumatic past|trauma history|childhood trauma",
      "trauma",
      ["Yes"],
    ],
    [
      "substance use|substance abuse|addiction|addict|addicts",
      "substance",
      ["Yes"],
    ],
    ["drug use|drug abuse|history of drug use", "drugHistory", ["Yes"]],
    ["on drugs|high on drugs|under the influence of drugs", "onDrugs", ["Yes"]],
    [
      "alcoholic|alcoholics|alcoholism|alcohol abuse",
      "alcoholHistory",
      ["Yes"],
    ],
    ["drunk|intoxicated|intoxication", "intoxicated", ["Yes"]],
    [
      "mental illness|mentally ill|mental health|mental health history|mental health issues|mental health problems|mental health issue|psychiatric|mental issues|history of mental illness",
      "mentalHealth",
      ["Yes"],
    ],
    ["schizophrenia|schizophrenic", "dxSchizophrenia", ["Yes"]],
    ["bipolar|bipolar disorder", "dxBipolar", ["Yes"]],
    ["depression|depressed", "dxDepression", ["Yes"]],
    ["ptsd", "dxPtsd", ["Yes"]],
    ["anxiety", "dxAnxiety", ["Yes"]],
    ["autism|autistic", "dxAutism", ["Yes"]],
    ["suicidal|suicidality", "suicidality", ["Yes"]],
    [
      "manifesto|manifestos|suicide note|suicide notes|legacy token|legacy tokens",
      "legacy",
      ["Yes"],
    ],
    [
      "leakage|leaked|leaked plans|leaked their plans|told someone|told others",
      "leakage",
      ["Yes"],
    ],
    ["warning signs|warning sign|red flags|red flag", "warning", ["Yes"]],
    ["signs of a crisis|signs of crisis|in crisis|crisis", "crisis", ["Yes"]],
    ["paranoid|paranoia", "paranoia", ["Yes"]],
    ["stressor|stressors|under stress", "stressors", ["Yes"]],
    [
      "money problems|financial problems|financial stress|financial trouble|financial stressor|financial stressors|financial",
      "stFinancial",
      ["Yes"],
    ],
    [
      "relationship problems|relationship trouble|relationship stress|relationship stressor",
      "stRelationship",
      ["Yes"],
    ],
    ["legal problems|legal trouble|legal stress", "stLegal", ["Yes"]],
    [
      "radicalized|radicalised|radicalization|radicalisation|radical",
      "radicalized",
      ["Yes"],
    ],
    [
      "second perpetrator|two perpetrators|multiple perpetrators|multiple shooters|two shooters|multiple offenders|more than one perpetrator|more than one shooter|accomplice|accomplices",
      "secondPerp",
      ["Yes"],
    ],

    ["women|woman|female|females|girl|girls", "@Gender", ["Female"]],
    ["men|man|male|males|boy|boys", "@Gender", ["Male"]],
    ["white|whites|caucasian", "@Race", ["White"]],
    [
      "black|blacks|african american|african-american|african americans",
      "@Race",
      ["Black"],
    ],
    [
      "hispanic|hispanics|latino|latinos|latina|latinas|latinx",
      "@Race",
      ["Hispanic"],
    ],
    ["asian|asians|asian american", "@Race", ["Asian"]],
    ["middle eastern|arab|arabs", "@Race", ["Middle Eastern"]],
    [
      "native american|native americans|indigenous",
      "@Race",
      ["Native American"],
    ],
    [
      "pastor|pastors|priest|priests|minister|ministers|clergy|reverend|reverends|preacher|preachers",
      "@Affiliation",
      ["Pastor"],
    ],
    ["imam|imams", "@Affiliation", ["Imam"]],
    [
      "church member|church members|congregant|congregants|parishioner|parishioners|worshipper|worshippers|worshipers|member of the church|members of the church|churchgoer|churchgoers",
      "@Affiliation",
      ["Church Member"],
    ],
    [
      "church employee|church employees|employee|employees|employed|staff|church staff",
      "@Affiliation",
      ["Employed"],
    ],
    [
      "former employee|former employees|ex-employee|ex-employees",
      "@Affiliation",
      ["Former Employee"],
    ],
    ["volunteer|volunteers", "@Affiliation", ["Volunteer"]],
    [
      "funeral attendee|funeral attendees|mourner|mourners",
      "@Affiliation",
      ["Funeral Attendee"],
    ],

    [
      "spouse|spouses|wife|wives|husband|husbands",
      "vicRelationship",
      ["Spouse"],
    ],
    [
      "ex|ex-wife|ex-husband|ex wife|ex husband|ex-girlfriend|ex-boyfriend|ex girlfriend|ex boyfriend|former partner",
      "vicRelationship",
      ["Ex-Relationship"],
    ],
    [
      "girlfriend|girlfriends|boyfriend|boyfriends",
      "vicRelationship",
      ["Relationship"],
    ],
    [
      "romantic partner|romantic partners|intimate partner|intimate partners|partner|partners|intimate partner violence",
      "vicRelationship",
      ["Spouse", "Relationship", "Ex-Relationship"],
    ],
    [
      "family member|family members|relative|relatives",
      "vicRelationship",
      ["Spouse", "Child", "Parent", "Other Relative"],
    ],
    [
      "own child|own children|son|sons|daughter|daughters",
      "vicRelationship",
      ["Child"],
    ],
    [
      "parent|parents|own parent|own parents|mother|father",
      "vicRelationship",
      ["Parent"],
    ],
    ["stranger|strangers", "vicRelationship", ["Stranger"]],
    [
      "acquaintance|acquaintances|someone they knew",
      "vicRelationship",
      ["Acquaintance"],
    ],
    ["friend|friends", "vicRelationship", ["Friend"]],
    [
      "coworker|coworkers|co-worker|co-workers|colleague|colleagues",
      "vicRelationship",
      ["Coworker"],
    ],
    [
      "boss|bosses|supervisor|supervisors",
      "vicRelationship",
      ["Supervisor / Boss"],
    ],
  ];
  // Age words: [phrases, lo, hi]
  const AGE_PHRASES = [
    [
      "child|children|kid|kids|minor|minors|juvenile|juveniles|underage",
      null,
      17,
    ],
    ["baby|babies|infant|infants|toddler|toddlers", null, 3],
    ["teen|teens|teenager|teenagers|teenage|adolescent|adolescents", 13, 19],
    ["adult|adults", 18, null],
    ["elderly|senior citizen|senior citizens|seniors|older adults", 65, null],
  ];
  const FIELD_PHRASES = [
    ["state|states", "state"],
    ["city|cities|town|towns", "city"],
    ["region|regions|part of the country|parts of the country", "region"],
    ["year|years|annually|yearly|over time|trend|trends|annual", "year"],
    ["month|months|monthly", "month"],
    ["day of the week|day of week|days of the week|day|days", "weekday"],
    ["time of day|times of day|time of the day|time", "timeOfDay"],
    [
      "weapon|weapons|weapon type|weapon types|type of weapon|types of weapon|types of weapons|weapon used|weapons used|method|methods",
      "weapon",
    ],
    [
      "motive|motives|situation|situations|reason|reasons|cause|causes|circumstance|circumstances",
      "situation",
    ],
    [
      "religion|religions|faith|faiths|denomination|denominations|religious group",
      "religion",
    ],
    [
      "area type|area types|density|urban or rural|urban vs rural|urban versus rural|setting|settings",
      "density",
    ],
    ["outcome|outcomes|on scene outcome", "outcome"],
    [
      "relationship|relationships|relationship to the perpetrator|relationship to perpetrator|relationship to the victim|relationship to victim",
      "vicRelationship",
    ],
    ["location|locations|where the victim was found", "vicLocation"],
    [
      "inside or outside|inside vs outside|inside versus outside|indoors or outdoors",
      "location",
    ],
    [
      "how weapons were obtained|how the weapon was obtained|weapon source|source of weapon|source of weapons|how guns were obtained|how the gun was obtained|how they got the gun|how they got the weapon",
      "weaponSource",
    ],
    ["race|races|ethnicity|ethnicities", "@Race"],
    ["gender|genders|sex|sexes", "@Gender"],
    ["age|ages|age group|age groups|age range|age ranges", "@AgeBand"],
    [
      "affiliation|affiliations|role in the church|connection to the church",
      "@Affiliation",
    ],
  ];

  const VICTIM_WORDS = new Set(
    list("victim|victims|killed|dead|died|deceased|murdered|slain|casualties")
  );
  const PERP_WORDS = new Set(
    list(
      "perpetrator|perpetrators|perp|perps|offender|offenders|shooter|shooters|suspect|suspects|killer|killers|attacker|attackers|gunman|gunmen|murderer|murderers|assailant|assailants|culprit|culprits|stabber"
    )
  );
  const NEGATIONS = new Set(
    list(
      "not|no|non|without|excluding|except|exclude|never|nor|isn't|wasn't|weren't|aren't|didn't|isnt|wasnt|werent|didnt"
    )
  );
  const NEG_BRIDGE = new Set(
    list(
      "a|an|the|in|by|with|any|for|involve|involving|involved|have|had|were|was|be|being|been|related|from|of|known|evidence|sign|signs|record|to|used|using|happen|happening|happened|took|place|occurring|occur"
    )
  );
  const GROUP_BEFORE = new Set(
    list(
      "by|per|each|every|across|which|what|compare|common|frequent|top|breakdown|distribution|split|versus|vs|between|different|deadliest|worst|safest|dangerous|bloodiest|popular"
    )
  );
  const LINKING = new Set(
    list(
      "a|an|the|of|for|and|or|were|was|is|are|who|that|all|whose|only|other|to|their"
    )
  );
  const STOP = new Set(
    list(
      "a|an|the|of|in|on|at|to|for|from|with|and|or|but|by|as|is|are|was|were|be|been|being|has|have|had|do|does|did|i|me|my|we|us|you|your|it|its|it's|this|that|these|those|there|their|theirs|they|them|he|she|his|her|him|who|whom|whose|which|what|when|where|why|how|if|then|than|so|such|just|only|also|all|any|each|every|some|most|more|less|least|fewest|many|much|few|number|numbers|count|counts|total|totals|amount|show|tell|give|list|find|see|display|get|want|know|please|can|could|would|should|will|may|might|let|let's|about|into|onto|over|under|during|while|between|among|across|per|versus|vs|compare|compared|comparison|break|broken|down|breakdown|distribution|split|chart|graph|plot|pie|bar|data|dataset|database|record|records|case|cases|attack|attacks|incident|incidents|event|events|homicide|homicides|murder|murders|killing|killings|crime|crimes|violence|violent|violently|happen|happens|happened|happening|occur|occurs|occurred|occurring|take|took|taken|place|places|church|churches|house|houses|worship|temple|temples|religious|building|buildings|property|site|sites|involve|involves|involved|involving|include|includes|including|included|use|uses|used|using|carried|out|committed|commit|commits|commiting|did|perpetrated|done|kill|kills|killed|murdered|die|dies|died|dead|death|deaths|deadly|deadliest|deadlier|fatal|fatalities|fatality|people|person|persons|individuals|someone|anyone|human|lives|life|lost|victim|victims|casualty|casualties|injured|injuries|injury|wounded|hurt|percent|percentage|percentages|proportion|share|fraction|rate|ratio|average|avg|mean|typical|typically|common|commonly|frequent|frequently|often|usual|usually|popular|highest|lowest|top|bottom|biggest|largest|smallest|worst|best|new|newest|latest|recent|recently|first|last|earliest|oldest|youngest|old|young|older|younger|year|years|month|months|day|days|time|times|age|aged|ages|same|other|different|type|types|kind|kinds|ever|been|up|not|no|non|without|never|except|excluding|exclude|related|known|having|like|look|looking|versus|against|toward|towards|near|around|united|states|state|us|usa|america|american|country|national|nationwide|when|since|until|till|before|after|because|due|both|either|neither|one|own|made|make|part|parts|result|resulted|resulting|resulted|cause|caused|led|end|ended|start|started|motivated|targeted|targeting|target|against|identified|present|sort|sorted|order|ordered|group|grouped|rank|ranked|ranking|histories|history|perpetrator's|victim's|within|past|went|got|gets|getting|go|really|actually|exactly|roughly|overall|combined|altogether|scene|scenes|dangerous|safest|bloodiest|s|evidence|area|areas|zone|zones|nobody|does|doing|began|begin|total|onward|onwards|on|there|here|were|carry|carrying|anything|something|everything|details|information|info|question|increase|increasing|increased|decrease|decreasing|decreased|rising|declining|growing|going"
    )
  );
  const NUMBER_WORDS = {
    zero: 0,
    one: 1,
    two: 2,
    three: 3,
    four: 4,
    five: 5,
    six: 6,
    seven: 7,
    eight: 8,
    nine: 9,
    ten: 10,
    eleven: 11,
    twelve: 12,
    fifteen: 15,
    twenty: 20,
  };
  // Cities that are also ordinary words need "in" or a capital before we believe them.
  const MONTHS = list(
    "January|February|March|April|May|June|July|August|September|October|November|December"
  );
  const DAYS = list("Sunday|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday");

  function createParser(engine) {
    const lex = new Map(); // phrase -> { kind, ... }
    const add = (phrases, entry, overwrite) => {
      for (const p of phrases) {
        const k = p.toLowerCase();
        if (!lex.has(k) || overwrite) lex.set(k, entry);
      }
    };
    for (const [p, f, v] of VALUE_PHRASES)
      add(list(p), { kind: "value", f, v });
    for (const [p, lo, hi] of AGE_PHRASES)
      add(list(p), { kind: "value", f: "@Age", range: [lo, hi] });
    for (const [p, f] of FIELD_PHRASES) add(list(p), { kind: "field", f });
    for (const [code, name] of Object.entries(STATES))
      add([name], { kind: "value", f: "state", v: [code] });
    add(["washington dc", "washington d.c.", "washington d.c", "d.c.", "d.c"], {
      kind: "value",
      f: "state",
      v: ["DC"],
    });
    const cityNames = engine.values("city").map((x) => x.value);
    add(["new york city", "nyc"], {
      kind: "value",
      f: "city",
      v: [
        "New York City",
        "New York",
        "Manhattan",
        "Brooklyn",
        "Queens",
        "Bronx",
        "Staten Island",
      ].filter((x) => cityNames.includes(x)),
    });
    add(
      [
        "mormon",
        "mormons",
        "lds",
        "lds church",
        "latter-day saints",
        "latter-day saint",
        "latter day saints",
      ],
      { kind: "text", f: "name", v: "latter-day saint" }
    );
    for (const m of MONTHS)
      if (m !== "May") add([m], { kind: "value", f: "month", v: [m] });
    for (const d of DAYS)
      add([d, d + "s"], { kind: "value", f: "weekday", v: [d] });
    for (const { value } of engine.values("city")) {
      if (typeof value === "string" && !Engine.UNKNOWN.has(value))
        add([value], {
          kind: "value",
          f: "city",
          v: [value],
          proper: !value.includes(" "),
        });
    }
    for (const [k, entry] of [...lex])
      if (entry.kind === "value" && !entry.proper && !k.endsWith("s"))
        add([k + "s"], entry);
    const maxWords = Math.max(
      ...[...lex.keys()].map((k) => k.split(" ").length)
    );
    const vocab = [...lex.keys()]
      .filter((k) => !k.includes(" ") && k.length >= 5 && !lex.get(k).proper)
      .concat(
        [...PERP_WORDS, ...VICTIM_WORDS, ...STOP].filter((w) => w.length >= 5)
      );
    const vocabSet = new Set(vocab);
    const maxYear = Math.max(...engine.cases.map((c) => c.year));

    // Typos only: one edit for short words, two for long ones, first letter must agree.
    function correct(word) {
      if (
        word.length < 5 ||
        lex.has(word) ||
        STOP.has(word) ||
        PERP_WORDS.has(word) ||
        VICTIM_WORDS.has(word)
      )
        return null;
      const max = word.length >= 8 ? 2 : 1;
      let best = null,
        bestD = max + 1;
      for (const w of vocabSet) {
        if (w[0] !== word[0] || Math.abs(w.length - word.length) > max)
          continue;
        const d = distance(word, w);
        if (d < bestD) {
          best = w;
          bestD = d;
        }
      }
      return best;
    }

    const docFreq = new Map();
    function frequency(term) {
      if (!docFreq.has(term)) {
        const re = engine.textRe(term);
        docFreq.set(
          term,
          engine.cases.filter((c) => re.test(engine.haystack(c))).length
        );
      }
      return docFreq.get(term);
    }

    function parse(question) {
      const q = String(question || "")
        .replace(/[“”]/g, '"')
        .replace(/[’‘]/g, "'")
        .replace(/[–—]/g, "-");
      const filters = []; // { f, op, v, at }
      const corrected = [];
      const ignored = [];

      // "quoted text" is always a literal search
      let rest = q.replace(/"([^"]+)"/g, (_, s) => {
        filters.push({ f: "*", op: "text", v: s.trim(), at: 0 });
        return " ";
      });
      rest = rest.replace(/(\d{4})\s*-\s*(\d{4})/g, "$1 to $2");
      const toks = (rest.match(/[A-Za-z][A-Za-z0-9'.-]*|\d+s?/g) || []).map(
        (raw) => {
          const r = raw.replace(/[.'-]+$/, "").replace(/'s$/i, "");
          return { raw: r, w: r.toLowerCase(), used: false };
        }
      );
      const allCaps = rest === rest.toUpperCase();
      toks.forEach((t) => {
        if (/^\d/.test(t.w) || frequency(t.w) > 0) return;
        const c = correct(t.w);
        if (c) {
          corrected.push([t.raw, c]);
          t.w = c;
        }
      });
      const w = (i) => (toks[i] ? toks[i].w : "");
      const n = toks.length;
      const use = (a, b) => {
        for (let i = a; i < b; i++) toks[i].used = true;
      };
      const num = (i) =>
        /^\d+$/.test(w(i)) ? Number(w(i)) : NUMBER_WORDS[w(i)];
      const isYear = (x) => x >= 1990 && x <= 2035;
      const roleOf = (i) =>
        PERP_WORDS.has(w(i)) ? "perp" : VICTIM_WORDS.has(w(i)) ? "vic" : null;

      const spec = {
        intent: "count",
        filters,
        measure: "cases",
        group: null,
        dir: "desc",
        limit: null,
        chart: null,
        listSort: null,
        base: null,
        ignored,
        corrected,
      };
      const people = []; // person attributes waiting for a role
      const groups = [];
      let extreme = null;

      // --- 1. Years -------------------------------------------------------------
      const setRange = (f, lo, hi, a, b) => {
        filters.push({ f, op: "range", v: [lo, hi], at: a });
        use(a, b);
      };
      for (let i = 0; i < n; i++) {
        if (toks[i].used) continue;
        const decade = /^(\d{4}|\d0)s$/.exec(w(i));
        if (decade) {
          const y =
            Number(decade[1]) < 100
              ? 2000 + Number(decade[1])
              : Number(decade[1]);
          if (isYear(y)) {
            setRange("year", y, y + 9, i, i + 1);
            continue;
          }
        }
        if (
          /^(last|past|previous|recent)$/.test(w(i)) &&
          /^(years?|decade)$/.test(w(i + 2)) &&
          num(i + 1) != null
        ) {
          const span = num(i + 1) * (w(i + 2) === "decade" ? 10 : 1);
          setRange("year", maxYear - span + 1, null, i, i + 3);
          continue;
        }
        if (/^(last|past)$/.test(w(i)) && w(i + 1) === "decade") {
          setRange("year", maxYear - 9, null, i, i + 2);
          continue;
        }
        if (/^(last|this)$/.test(w(i)) && w(i + 1) === "year") {
          const y = new Date().getFullYear() - (w(i) === "last" ? 1 : 0);
          setRange("year", y, y, i, i + 2);
          continue;
        }
        const y = num(i);
        if (!/^\d{4}$/.test(w(i)) || !isYear(y)) continue;
        const prev = w(i - 1);
        if (
          /^(to|and|through|thru|until)$/.test(w(i + 1)) &&
          isYear(num(i + 2)) &&
          (w(i + 1) !== "and" || prev === "between")
        ) {
          setRange(
            "year",
            Math.min(y, num(i + 2)),
            Math.max(y, num(i + 2)),
            i,
            i + 3
          );
        } else if (
          prev === "since" ||
          (prev === "from" && /^(on|onwards?)$/.test(w(i + 1)))
        )
          setRange("year", y, null, i, i + 1);
        else if (prev === "after") setRange("year", y + 1, null, i, i + 1);
        else if (prev === "before") setRange("year", null, y - 1, i, i + 1);
        else if (/^(until|till|through)$/.test(prev))
          setRange("year", null, y, i, i + 1);
        else {
          filters.push({ f: "year", op: "in", v: [y], at: i });
          use(i, i + 1);
        }
      }

      // --- 2. "mass shooting" (four or more killed by gunfire) --------------------
      for (let i = 0; i < n - 1; i++) {
        if (
          w(i) === "mass" &&
          /^(shootings?|killings?|murders?|casualty)$/.test(w(i + 1))
        ) {
          filters.push({ f: "killed", op: "range", v: [4, null], at: i });
          if (/^shooting/.test(w(i + 1)))
            filters.push({ f: "weapon", op: "in", v: GUNS, at: i });
          use(i, i + 2);
        }
      }

      // --- 3. Number comparisons: "more than 3 killed", "victims under 18" -----------
      for (let i = 0; i < n; i++) {
        if (toks[i].used) continue;
        let lo = null,
          hi = null,
          a = i,
          b = i,
          cmp = false,
          ageWord = false;
        const two = w(i) + " " + w(i + 1);
        const setCmp = (len, fn) => {
          const x = num(i + len);
          if (x == null || toks[i + len].used) return;
          [lo, hi] = fn(x);
          b = i + len + 1;
          cmp = true;
        };
        if (/^(more than|greater than)$/.test(two))
          setCmp(2, (x) => [x + 1, null]);
        else if (two === "older than") {
          ageWord = true;
          setCmp(2, (x) => [x + 1, null]);
        } else if (/^(less than|fewer than)$/.test(two))
          setCmp(2, (x) => [null, x - 1]);
        else if (two === "younger than") {
          ageWord = true;
          setCmp(2, (x) => [null, x - 1]);
        } else if (two === "at least") setCmp(2, (x) => [x, null]);
        else if (two === "at most" || two === "up to")
          setCmp(2, (x) => [null, x]);
        else if (w(i) === "exactly") setCmp(1, (x) => [x, x]);
        else if (/^(under|below)$/.test(w(i))) {
          ageWord = true;
          setCmp(1, (x) => [null, x - 1]);
        } else if (/^(over|above)$/.test(w(i))) {
          ageWord = true;
          setCmp(1, (x) => [x + 1, null]);
        } else if (/^(aged?|ages)$/.test(w(i)) && num(i + 1) != null) {
          ageWord = true;
          setCmp(1, (x) => [x, x]);
        } else if (
          num(i) != null &&
          /^(or|and)$/.test(w(i + 1)) &&
          /^(more|over|older|above|up)$/.test(w(i + 2))
        ) {
          [lo, hi] = [num(i), null];
          b = i + 3;
          cmp = true;
          ageWord = w(i + 2) === "older";
        } else if (
          num(i) != null &&
          w(i + 1) === "or" &&
          /^(less|fewer|under|younger)$/.test(w(i + 2))
        ) {
          [lo, hi] = [null, num(i)];
          b = i + 3;
          cmp = true;
          ageWord = w(i + 2) === "younger";
        } else if (
          /^(between|from|aged?|ages)$/.test(w(i)) &&
          num(i + 1) != null &&
          /^(and|to)$/.test(w(i + 2)) &&
          num(i + 3) != null &&
          !toks[i + 1].used
        ) {
          [lo, hi] = [num(i + 1), num(i + 3)];
          b = i + 4;
          cmp = true;
          ageWord = true;
        } else if (
          num(i) != null &&
          !/^(the|top|last|first)$/.test(w(i - 1)) &&
          !(w(i) === "one")
        ) {
          [lo, hi] = [num(i), num(i)];
          b = i + 1;
          cmp = "bare";
        }
        // "ages 20 to 30"
        if (
          cmp &&
          /^(aged?|ages)$/.test(w(i)) &&
          /^(to|and)$/.test(w(i + 2)) &&
          num(i + 3) != null
        ) {
          [lo, hi] = [num(i + 1), num(i + 3)];
          b = i + 4;
        }
        if (!cmp) continue;
        // "men over 50 killed": a person just before makes it an age
        if (
          ageWord === true &&
          hi !== 0 &&
          (roleOf(a - 1) || (lex.get(w(a - 1)) || { f: "" }).f[0] === "@")
        )
          ageWord = "yes";
        // What is being counted? Look at the next word or two, then the one before.
        let k = b;
        while (
          /^(people|persons|or|years?|old|of|age|were|was|more|other|victims?)$/.test(
            w(k)
          ) &&
          k < b + 4
        ) {
          if (
            /^(old|age)$/.test(w(k)) ||
            (/^years?$/.test(w(k)) && w(k + 1) === "old")
          )
            ageWord = "yes";
          k++;
        }
        const span = toks.slice(b, k + 1).map((t) => t.w);
        const before = toks.slice(Math.max(0, a - 3), a).map((t) => t.w);
        const hurt = /^(injured|injuries|wounded|hurt|injury)$/;
        const died =
          /^(killed|dead|deaths?|died|fatalities|victims?|murdered|casualties|people)$/;
        if (ageWord === "yes") {
          people.push({ f: "@Age", range: [lo, hi], a, b: k });
          use(a, Math.max(b, Math.min(k, n)));
        } else if (
          span.some((s) => hurt.test(s)) ||
          (before.some((s) => hurt.test(s)) && !ageWord)
        ) {
          filters.push({ f: "injured", op: "range", v: [lo, hi], at: a });
          use(a, b);
          for (let j = b; j <= k && j < n; j++)
            if (hurt.test(w(j)) || died.test(w(j))) toks[j].used = true;
        } else if (
          span.some((s) => died.test(s)) &&
          !(
            ageWord &&
            !/^(people|killed|dead|deaths|fatalities|died|victims)$/.test(w(b))
          )
        ) {
          filters.push({ f: "killed", op: "range", v: [lo, hi], at: a });
          use(a, b);
          for (let j = b; j <= k && j < n; j++)
            if (died.test(w(j))) toks[j].used = true;
        } else if (ageWord) {
          people.push({ f: "@Age", range: [lo, hi], a, b });
          use(a, b);
        } else if (before.some((s) => /^(killed|killing|kill)$/.test(s))) {
          filters.push({ f: "killed", op: "range", v: [lo, hi], at: a });
          use(a, b);
        }
      }

      // "outside Texas" means not in Texas; "attacks outside" is about the building
      for (let i = 0; i < n; i++) {
        if (w(i) !== "outside") continue;
        const j = w(i + 1) === "of" ? i + 2 : i + 1;
        const place = [3, 2, 1]
          .map((k) =>
            lex.get(
              toks
                .slice(j, j + k)
                .map((t) => t.w)
                .join(" ")
            )
          )
          .find(Boolean);
        if (place && /^(state|city|region)$/.test(place.f)) {
          toks[i].w = "not";
          toks[i].used = true;
        }
      }

      // "how did they get the gun" asks about the source, not for shootings
      const got =
        /\bhow\b.*\b(get|got|obtain|obtained|acquire|acquired|buy|bought)\b.*?\b(guns?|weapons?|firearms?)\b/i.exec(
          rest
        );
      if (got) {
        const i = toks.findIndex((t) => t.w === got[2].toLowerCase());
        groups.push({ f: "weaponSource", a: i, b: i + 1, near: true });
        toks.forEach((t) => {
          if (
            /^(get|got|obtain|obtained|acquire|acquired|buy|bought)$/.test(t.w)
          )
            t.used = true;
        });
        use(i, i + 1);
      }

      // --- 4. Phrase lexicon, longest first ------------------------------------------
      const claimed = [];
      for (let len = Math.min(maxWords, n); len >= 1; len--) {
        for (let i = 0; i + len <= n; i++) {
          if (toks.slice(i, i + len).some((t) => t.used)) continue;
          const phrase = toks
            .slice(i, i + len)
            .map((t) => t.w)
            .join(" ");
          let entry = lex.get(phrase);
          if (len === 1) {
            const raw = toks[i].raw;
            if (!allCaps && /^[A-Z]{2}$/.test(raw) && STATES[raw])
              entry = { kind: "value", f: "state", v: [raw] };
            if (phrase === "may" && /^(in|during|every|each)$/.test(w(i - 1)))
              entry = { kind: "value", f: "month", v: ["May"] };
            if (
              entry &&
              entry.proper &&
              !/^(in|near|around|from|at|or|and)$/.test(w(i - 1)) &&
              !/^[A-Z]/.test(raw)
            )
              entry = null;
          }
          if (!entry) continue;
          if (entry.kind === "field" && len === 1) {
            // Words like "time" and "day" are only fields when used as one.
            if (
              /^(time|day|days|setting|settings|location|locations|method|methods|cause|causes|reason|reasons)$/.test(
                phrase
              ) &&
              !nearGroupWord(i)
            )
              continue;
            if (/^(states?)$/.test(phrase) && w(i - 1) === "united") continue;
            if (
              /^(age|ages)$/.test(phrase) &&
              /^(average|mean|avg|typical)$/.test(w(i - 1))
            )
              continue;
          }
          use(i, i + len);
          claimed.push({ ...entry, a: i, b: i + len, phrase });
        }
      }
      claimed.sort((x, y) => x.a - y.a);

      function nearGroupWord(i) {
        for (let j = i - 1; j >= Math.max(0, i - 3); j--) {
          if (GROUP_BEFORE.has(w(j))) return true;
          if (!LINKING.has(w(j)) && w(j) !== "most" && num(j) == null)
            return false;
        }
        return false;
      }
      function negated(i) {
        for (let j = i - 1; j >= Math.max(0, i - 4); j--) {
          if (NEGATIONS.has(w(j))) return true;
          if (w(j) === "than" && w(j - 1) === "other") return true;
          if (!NEG_BRIDGE.has(w(j))) return false;
        }
        return false;
      }

      // Who does a person word at [a, b) describe?
      const personSpans = claimed.filter((c) => c.f[0] === "@").concat(people);
      const inPerson = (i) => personSpans.some((p) => i >= p.a && i < p.b);
      function role(a, b, isField) {
        // "pastors who killed" / "women who were shot"
        if (/^(who|that)$/.test(w(b))) {
          if (
            /^(killed|shot|stabbed|murdered|attacked|committed|did|opened|used|had)$/.test(
              w(b + 1)
            )
          )
            return "perp";
          if (/^(were|was|died|got)$/.test(w(b + 1))) return "vic";
        }
        // "white shooters", "race of the victims"
        for (let j = b; j < Math.min(n, b + 5); j++) {
          if (roleOf(j)) return roleOf(j);
          if (inPerson(j)) continue;
          if (!/^(of|for|the|all|church)$/.test(w(j))) break;
        }
        // "killed by women", "attacks by white men"
        for (let j = a - 1; j >= Math.max(0, a - 6); j--) {
          if (inPerson(j) || /^(a|an|the|their|or|and)$/.test(w(j))) continue;
          if (w(j) === "by" && !isField) return "perp";
          break;
        }
        for (let j = a - 1; j >= 0; j--) if (roleOf(j)) return roleOf(j);
        for (let j = b; j < n; j++) if (roleOf(j)) return roleOf(j);
        return "vic";
      }
      const resolve = (f, a, b, isField) =>
        f[0] === "@" ? role(a, b, isField) + f.slice(1) : f;

      const values = [];
      for (const c of claimed.concat(
        people.map((p) => ({ ...p, kind: "value" }))
      )) {
        if (c.kind === "text") {
          filters.push({ f: c.f, op: "text", v: c.v, at: c.a });
          continue;
        }
        const f = resolve(c.f, c.a, c.b, c.kind === "field");
        if (c.kind === "field") {
          groups.push({ f, a: c.a, b: c.b, near: nearGroupWord(c.a) });
          continue;
        }
        if (c.range)
          values.push({
            f,
            op: "range",
            v: c.range,
            at: c.a,
            neg: negated(c.a),
          });
        else
          values.push({
            f,
            op: negated(c.a) ? "notin" : "in",
            v: c.v,
            at: c.a,
          });
      }
      // "pastor's wife", "killed by a stranger": a relationship said of the perpetrator
      // is still the victim's relationship field, so nothing more to do here.
      for (const v of values) {
        if (v.neg) {
          // "not under 18" -> flip the open end
          const [lo, hi] = v.v;
          v.v = lo == null ? [hi + 1, null] : hi == null ? [null, lo - 1] : v.v;
          delete v.neg;
        }
        delete v.neg;
        const same = filters.find(
          (x) =>
            x.f === v.f && x.op === v.op && v.op !== "range" && v.op !== "text"
        );
        // "Texas or Florida", "handguns and knives": one field, several values
        if (same) {
          v.v.forEach((x) => same.v.includes(x) || (same.v = [...same.v, x]));
          same.multi = true;
        } else filters.push({ ...v, v: [...v.v] });
      }
      // Two separate years mean either one
      const years = filters.filter((x) => x.f === "year" && x.op === "in");
      if (years.length > 1) {
        years[0].v = [...new Set(years.flatMap((y) => y.v))];
        years[0].multi = true;
        years.slice(1).forEach((y) => filters.splice(filters.indexOf(y), 1));
      }
      // "handgun shooting" / "shooting with a rifle": the specific gun wins over "any gun"
      const wf = filters.find(
        (x) => x.f === "weapon" && x.op === "in" && x.multi
      );
      if (
        wf &&
        /\b(shoot|shot|gun|firearm)/i.test(q) &&
        !/\b(guns|firearms|shootings)\s+(vs|versus|or|and)\b/i.test(q)
      ) {
        const named = claimed
          .filter((c) => c.f === "weapon" && c.v !== GUNS && c.v)
          .flatMap((c) => c.v);
        if (named.length && named.every((x) => GUNS.includes(x)))
          wf.v = [...new Set(named)];
      }

      // --- 5. What is being asked --------------------------------------------------
      const text = " " + toks.map((t) => t.w).join(" ") + " ";
      const has = (re) => re.test(text);
      if (has(/ pie /)) spec.chart = "pie";
      if (has(/ bars? /)) spec.chart = "bar";

      const deaths = has(
        / (deaths?|fatalities|lives|how many (people|victims|persons)|number of (people|victims)|killed the most|most (people|victims)( were)? (killed|dead)|people (killed|died|were killed|have died|have been killed)|total victims|victims by|victims per) /
      );
      if (
        has(
          / how many (\w+ )?(\w+ )?(were )?(injured|wounded|hurt) | (number of|total|most) (injured|injuries|wounded) | injuries (by|per) /
        )
      )
        spec.measure = "injured";
      else if (
        deaths &&
        !(
          filters.some((f) => f.f === "killed") &&
          !has(
            / (how many|number of) (people|victims|persons) | (deaths?|died) /
          )
        )
      )
        spec.measure = "victims";

      // "how many women were killed", "how many pastors died": count people
      const hm =
        text.indexOf(" how many ") >= 0
          ? toks.findIndex((t, i) => t.w === "how" && w(i + 1) === "many") + 2
          : -1;
      if (hm > 1 && spec.measure === "cases") {
        const p = personSpans.find((s) => s.a <= hm + 1 && s.a >= hm);
        if (p && role(p.a, p.b) === "vic") spec.measure = "victims";
      }

      // Averages
      const av = toks.findIndex((t) =>
        /^(average|avg|mean|typical)$/.test(t.w)
      );
      if (av >= 0) {
        const near = toks.slice(av, av + 8).map((t) => t.w);
        if (near.some((x) => /^(age|ages|old)$/.test(x))) {
          const at = av + near.findIndex((x) => /^(age|ages|old)$/.test(x));
          spec.measure = "avg:" + role(at, at + 1) + "Age";
        } else if (near.some((x) => /^(injured|injuries|wounded)$/.test(x)))
          spec.measure = "avg:injured";
        else if (
          near.some((x) =>
            /^(killed|deaths?|victims?|fatalities|died)$/.test(x)
          )
        )
          spec.measure = "avg:killed";
        if (spec.measure.startsWith("avg:")) {
          for (let g = groups.length - 1; g >= 0; g--)
            if (/AgeBand$/.test(groups[g].f)) groups.splice(g, 1);
        }
      }

      // Grouping. Prefer a field that follows "by", "per", "which"...
      const picked = groups.find((g) => g.near) || groups[0];
      if (picked) spec.group = picked.f;
      if (groups.length > 1)
        groups
          .filter((g) => g.f !== spec.group)
          .forEach((g) =>
            ignored.push(
              toks
                .slice(g.a, g.b)
                .map((t) => t.raw)
                .join(" ")
            )
          );
      if (!spec.group) {
        if (
          /^where (do|did|are|were|have|has|is|was|most)( |$)/.test(text.trim())
        )
          spec.group = "state";
        else if (/^why( |$)/.test(text.trim())) spec.group = "situation";
        else if (/^when( |$)/.test(text.trim())) spec.group = "year";
        else if (
          has(
            / (increas\w+|decreas\w+|rising|declining|growing|going (up|down)) /
          )
        )
          spec.group = "year";
        else if (has(/ (compare|compared|comparison|vs|versus) /)) {
          const m = filters.find((x) => x.multi);
          if (m) spec.group = m.f;
        }
      }
      // "ages of victims under 18" keeps its filter; "handguns by weapon" is just the filter
      if (
        spec.group &&
        engine.levelOf(spec.group) === "victim" &&
        spec.measure === "cases" &&
        !has(/ (cases|attacks|incidents) /)
      )
        spec.measure = "victims";

      // Superlatives
      const top = toks.findIndex(
        (t, i) =>
          /^(top|first|last)$/.test(t.w) &&
          num(i + 1) != null &&
          !toks[i + 1].used
      );
      if (top >= 0) {
        spec.limit = num(top + 1);
        use(top, top + 2);
      }
      if (has(/ (fewest|least|lowest|safest|rarest) /) && !has(/ at least /))
        spec.dir = "asc";
      if (
        has(
          / (deadliest|worst|bloodiest|biggest|largest|most deadly) | (most|highest) (deaths|killed|victims|fatalities|casualties|lives) | killed the most /
        )
      )
        extreme = "killed";
      else if (has(/ most (injured|injuries|wounded) /)) extreme = "injured";
      else if (has(/ (youngest) /)) extreme = "youngest";
      else if (
        has(/ oldest /) &&
        (personSpans.length ||
          has(
            / oldest (\w+ )?(victims?|perpetrators?|offenders?|shooters?|suspects?|killers?|person|people|gunman) /
          ))
      )
        extreme = "oldest";
      else if (
        has(
          / (latest|newest|most recent|last|recent) (\w+ )?(\w+ )?(\d+ )?(cases?|attacks?|incidents?|homicides?|murders?|shootings?|killings?|stabbings?) | most recent /
        )
      )
        extreme = "recent";
      else if (
        has(
          / (earliest|oldest|first) (\w+ )?(\w+ )?(cases?|attacks?|incidents?|homicides?|murders?|shootings?|killings?|stabbings?) /
        )
      )
        extreme = "first";
      if (extreme) {
        if (spec.group && extreme === "killed") spec.measure = "victims";
        else if (spec.group && extreme === "injured") spec.measure = "injured";
        else if (!spec.group && !spec.measure.startsWith("avg:")) {
          spec.intent = "list";
          const i = toks.findIndex((t) => /^(youngest|oldest)$/.test(t.w));
          const who = i >= 0 ? role(i, i + 1) : "vic";
          spec.listSort = {
            killed: "-killed",
            injured: "-injured",
            recent: "-date",
            first: "date",
            youngest: who + "Age",
            oldest: "-" + who + "Age",
          }[extreme];
          const plural = has(
            / (cases|attacks|incidents|homicides|murders|shootings|killings|stabbings|victims|perpetrators|offenders|shooters|killers) /
          );
          spec.limit = spec.limit || (plural ? 10 : 1);
          spec.measure = "cases";
        }
      } else if (
        !spec.group &&
        has(/ (show|list|find|which|see|display|give) /) &&
        !has(/ how many | percent| share | proportion /)
      )
        spec.intent = "list";

      // Percentages: the condition after the verb is the numerator, the rest the base.
      if (
        has(
          / (percent|percentage|percentages|proportion|share|fraction|often) /
        ) &&
        !spec.measure.startsWith("avg:")
      ) {
        if (!spec.group && filters.length) {
          const from = toks.findIndex((t) =>
            /^(percent|percentage|percentages|proportion|share|fraction|often)$/.test(
              t.w
            )
          );
          // The main verb splits base from condition: "of shootings in Texas | were | gang
          // related". One inside "who were..." or "killed in..." only counts if it is all
          // there is.
          const at = (re, skipRelative, own = 1) =>
            toks.findIndex(
              (t, i) =>
                i > from &&
                re.test(t.w) &&
                !(skipRelative && /^(who|that|which)$/.test(w(i - 1))) &&
                filters.some((f) => f.at >= i + own)
            );
          const strong =
            /^(were|was|are|is|involved|involve|had|have|has|took|used|use|ended|did|do)$/;
          let verb = at(strong, true);
          if (verb < 0) verb = at(strong, false);
          if (verb < 0)
            verb = at(
              /^(happened|happen|occurred|occur|killed|who|that)$/,
              false
            );
          if (verb < 0 && filters.length > 1)
            verb = at(/^(with|by|in|on|at)$/, false, 0);
          spec.intent = "percent";
          // "percentage of victims who were women" is a share of people, not of cases
          if (
            roleOf(
              toks.findIndex((t, i) => i > from && !/^(of|the|all)$/.test(t.w))
            ) === "vic"
          )
            spec.measure = "victims";
          spec.base = filters.filter((f) => verb >= 0 && f.at < verb);
          if (spec.base.length === filters.length) spec.base = [];
        }
      }

      // --- 6. Leftover words become a text search --------------------------------------
      const singles = [];
      toks.forEach((t, i) => {
        if (
          t.used ||
          STOP.has(t.w) ||
          roleOf(i) ||
          NEGATIONS.has(t.w) ||
          NUMBER_WORDS[t.w] != null
        )
          return;
        if (/^\d+$/.test(t.w)) {
          ignored.push(t.raw);
          return;
        }
        singles.push({ i, term: stem(stem(t.w)), raw: t.raw });
      });
      for (let s = 0; s < singles.length; s++) {
        // Adjacent leftovers that occur together are searched as a phrase ("palm sunday")
        const x = singles[s],
          y = singles[s + 1];
        if (y && y.i === x.i + 1 && frequency(w(x.i) + " " + w(y.i)) > 0) {
          filters.push({
            f: "*",
            op: "text",
            v: w(x.i) + " " + w(y.i),
            at: x.i,
          });
          s++;
          continue;
        }
        const df = frequency(x.term);
        if (df === 0 || df > engine.cases.length * 0.4) ignored.push(x.raw);
        else filters.push({ f: "*", op: "text", v: x.term, at: x.i });
      }

      const strip = ({ f, op, v }) => ({ f, op, v });
      if (spec.base) spec.base = spec.base.map(strip);
      spec.filters = filters.map(strip);
      spec.understood = !!(
        spec.filters.length ||
        spec.group ||
        spec.listSort ||
        spec.measure !== "cases" ||
        has(/ how many | (list|show) /)
      );
      return spec;
    }
    return { parse };
  }

  function stem(x) {
    if (x.length > 6 && x.endsWith("ing")) return x.slice(0, -3);
    if (x.length > 5 && x.endsWith("ies")) return x.slice(0, -3);
    if (x.length > 5 && x.endsWith("ed")) return x.slice(0, -2);
    if (x.length > 4 && x.endsWith("s") && !x.endsWith("ss"))
      return x.slice(0, -1);
    return x;
  }

  function distance(a, b) {
    // Edit distance counting a swap of neighbouring letters as one edit
    const d = Array.from({ length: a.length + 1 }, (_, i) => [
      i,
      ...Array(b.length).fill(0),
    ]);
    for (let j = 0; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++)
      for (let j = 1; j <= b.length; j++) {
        d[i][j] = Math.min(
          d[i - 1][j] + 1,
          d[i][j - 1] + 1,
          d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
        );
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
          d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    return d[a.length][b.length];
  }

  globalThis.NLQ = { createParser, STATES };
})();
