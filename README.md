# Still paying?

Finds the subscriptions you forgot about. Export a statement from your bank or card, open it in the page, and see what repeats, what it costs a year and when it charges next. Mark each one keep or cancel and watch the total drop.

The statement is read in your browser. There is no upload, no bank login and no account, and the page's security policy blocks it from making outside requests. Nothing is stored: close the page and it is gone.

![The example statement, with two subscriptions marked cancel](screenshot.png)

## Run it

```
npm install
npm run build
npm test
```

Then serve `site/` with any static server, for example `npx esbuild --servedir=site`. The folder is self-contained and uses relative paths.

## Using it

- Open one or more CSV, OFX or QFX files. Rows that appear in two overlapping files count once.
- The example button loads an invented statement.
- **Maybe** holds things that repeat but look like rent, a bill or a habit. "Count it" moves one into the total.
- **Download reminders** saves an `.ics` file with an all-day note 3 days before each charge you have not marked keep.
- **Copy cancel list** and **Save the whole list** are the only ways your choices outlive the visit.

## How it works

- `src/csv.js`, `src/columns.js`, `src/dates.js`, `src/ofx.js`, `src/statement.js`: reading. Columns come from header names in English or French, or from the contents when there is no header. Day and month order is worked out from the whole file, and the page asks only when both readings fit.
- `src/merchant.js`: strips reference numbers, payment prefixes, towns and provinces, then groups what is left.
- `src/detect.js`: looks for charges spaced a week, two weeks, a month, three months or a year apart, allowing for weekends, a missed charge and price rises.
- `src/ics.js`, `src/lists.js`: what you can take away.
- `src/main.js`, `src/view.js`, `src/ask.js`, `src/dom.js`: the page. File text is only ever added as text, never as HTML.

Money is counted in whole cents throughout.

## How well it finds them

`npm run measure` plants subscriptions in generated statements among groceries, coffee, fares, rent, a power bill, a barber and a weekly lunch, then counts. These are 300 statements per row, on seeds not used while tuning:

| Statements | Planted, with 2 or more charges | Found | False alarms |
| --- | --- | --- | --- |
| 12 months | 2,400 | 2,400 | 26 |
| 14 months, so some yearly ones charge twice | 2,652 | 2,652 | 30 |
| 6 months | 2,400 | 2,093 | 134 |
| 12 months, awkward cases | 2,100 | 2,015 | 32 |

Found means listed as a sure subscription with the right rhythm. Most of the rest land in Maybe. The awkward cases are a membership at a shop you also buy from, two subscriptions from one merchant, trial prices, 28-day billing and dates that slip by up to 6 days. Most false alarms are the same-price weekly lunch or the barber, and on 6 months the power bill too.

The generator was written alongside the detector, so real statements will do worse than this. Its merchants are invented and its noise is tidier than life.

## Limits

- A yearly charge needs two sightings, so 13 months or more of statements. A quarterly one needs three to be sure.
- A habit at one fixed price on a steady day looks exactly like a subscription. Open it and choose "This is not a subscription".
- Something billed every 28 days is listed as monthly, which understates its yearly cost by about 8%.
- Foreign prices that move with the exchange rate are shown as "About".
- Charges in different currencies are treated as one currency.
- PDF and Excel files are not read. Files stop at 10 MB or 50,000 rows.

## Licence

MIT, see `LICENSE`. The typeface is M PLUS Rounded 1c, under the SIL Open Font License in `site/fonts/OFL.txt`.
