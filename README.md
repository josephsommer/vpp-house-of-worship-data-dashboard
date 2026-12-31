# VPP House of Worship Data Dashboard

A static site for exploring the Violence Project's House of Worship database: 399 cases, 2000–2025.

- **Cases**: search, filter by any field, and read each case in full.
- **Charts**: bar and pie charts of cases, people killed, people injured, or averages, by any coded field. Click a bar or slice to see its cases.
- **Ask**: plain-English questions, such as "which states had the most shootings since 2015".
<!-- Hidden for now: see the comment in index.html.
- **Discussion**: the rate of congregations affected by homicide, one person's average chance of being killed or injured, the census both are based on, and the US traffic death rate per licensed driver.
-->

A switch at the top of every view, **Hide cases not tied to the house of worship**, leaves out the 183 cases where the place was only the setting, where the violence happened elsewhere, or where too little is known. It is off by default, and links remember it.

Everything runs in the browser. There is no server, build step, framework or network call.

## Run it

Open `index.html`, or serve the folder:

    python -m http.server 8123

## Publish it

Every push to `main` runs the tests and, if they pass, deploys to GitHub Pages: <https://josephsommer.github.io/vpp-house-of-worship-data-dashboard/>. The workflow is `.github/workflows/deploy.yml`.

To host it elsewhere, upload `index.html`, `css/` and `js/` to any static host. The spreadsheet, `tools/` and `tests/` are not needed there.

## Update the data

The site reads `js/data.js`, generated from the workbook:

    pip install -r tools/requirements.txt
    python tools/build_data.py

The script stops if a column is missing, and lists anything in the workbook that looked wrong. New columns need a line in its field list.

## Choose which cases the switch hides

`tools/incidental_cases.csv` lists them, one per row, and opens in Excel. Add or delete rows, then run `build_data.py` again. `reason` is one of:

- `location`: the place was only the setting, such as a robbery or drug deal in the parking lot.
- `elsewhere`: a body was left there, or the violence began or took place somewhere else.
- `unsolved`: no attacker identified, and no known link between the victim and the place.

The list was made for this site by reading the case write-ups; it is not part of the original database. A case stays in if the building was in use, the violence was inside, or someone involved was there because of it. New cases are never hidden until they are added to the list. The script stops if an id and name no longer match the workbook.

## How Ask works

`js/nlq.js` is a rule-based parser, not an AI model. It matches words to the database's fields and values, works out whether a description means the victim or the perpetrator, and searches the case write-ups for words it cannot place. The "Read as" chips show how a question was understood, and each can be removed.

It returns a small query object (`filters`, `measure`, `group`, ...). To use an LLM later, have it return the same object in place of `parse()`. An API key cannot be hidden in a static site, so that would need a small proxy or a key each user supplies.

To teach it a new word, add it to the lists at the top of the file and a line to `tests/nlq.test.js`.

## Reading the numbers

- "No evidence" means researchers found nothing on record. It does not rule something out.
- "Mass shooting" in Ask means four or more people killed with a firearm. The database has no such field.
<!-- - The Discussion rate is cases divided by the 356,910 congregations in the 2020 U.S. Religion Census. It covers the whole period, with a yearly average beside it. A person's chance is people killed or injured divided by the census's 161.2 million adherents; violence with no death is not in the database, so it is an undercount. Both counts are in `js/engine.js` (`CONGREGATIONS`, `ADHERENTS`), with the 2024 traffic figures (`TRAFFIC`); the citations are in `js/app.js`. -->
- Region is added from the state, using Census Bureau regions.
- Victims recorded as "Unborn", "1 month" or "11 months" count as age 0 in age filters and averages.

## Tests

    node --test "tests/*.test.js"

| File | Role |
|---|---|
| `js/engine.js` | Filtering and aggregation |
| `js/nlq.js` | Question to query |
| `js/answer.js` | Query result to words |
| `js/charts.js` | Bars, columns, pies |
| `js/app.js` | Views, routing, filter dialog |
