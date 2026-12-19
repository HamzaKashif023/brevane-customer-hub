# Test job sheets (bons d'intervention) — synthetic

Synthetic test images for the photo → AI reading → customer match → contract check → pricing flow.
All data comes from `case/data` (100% synthetic company "Brévane Froid & Cuisine", Lyon branch).
The handwriting is a font ("Ink Free"), not real handwriting; the bon numbers (LY26-6101, LY26-6114) and the
client signatory names are invented and do not exist in the data.

| File | What it is |
|---|---|
| `sheet-confort.png` | Sheet A, flat scan, 1240x1754 |
| `sheet-confort-photo.png` | Sheet A again, as a phone photo (tilt/perspective, desk background, uneven light) |
| `sheet-no-contract.png` | Sheet B, flat scan, 1240x1754 |
| `blank-job-sheet.pdf` | Blank form, A4, 1 page — print and fill in by pen |

## Ground truth

| | Sheet A (`sheet-confort*.png`) | Sheet B (`sheet-no-contract.png`) |
|---|---|---|
| N° bon (invented) | LY26-6101 | LY26-6114 |
| Customer id | 411LY0128 | 411LY0194 |
| Customer name (CRM) | BAO FACTORY LYON-2E | LE COMPTOIR LYONNAIS LYON-6E |
| Written on sheet as | "BAO FACTORY Lyon 2e" | "Le Comptoir Lyonnais Lyon 6e" |
| Address (CRM) | 16 avenue Foch, 69002 Lyon 2e | 154 rue Pasteur, 69006 Lyon 6e |
| Contract | CT-LY-0051 — Confort, actif, tacit renewal, started 2019-12-01, no end date, 2 machines | none (no row in `contrats_maintenance.csv`) |
| Equipment | EQ-102520 — Vitrine réfrigérée Kalda KAL-VR867, S/N KA23991545, "salle" (covered by CT-LY-0051) | EQ-109792 — Armoire réfrigérée Polarys POL-AR363, S/N PO16276220, "cuisine" |
| Type | Dépannage | Dépannage |
| Date | Monday 30/11/2026 | Wednesday 02/12/2026 |
| Arrival / departure | 09:10 / 10:25 | 14:05 / 15:50 |
| Minutes on site | 75 | 105 |
| Technician | Hélène Dumas (E093, HDU, frigoriste senior, Vénissieux) | Sophie Leclercq (E109, SLE, frigoriste confirmé, Vénissieux) |
| Part 1 | VEVAP-KAL-107 — Ventilateur évaporateur EC Kalda 107 — qty 1 — 210.69 € HT | VCOND-POL-121 — Ventilateur condenseur Polarys 121 — qty 1 — 112.54 € HT |
| Part 2 | THERM-UNI-121 — Thermostat mécanique universel — qty 1 — 52.55 € HT | JOINT-UNI-142 — Joint de porte magnétique — qty 1 — 55.81 € HT |
| Parts total (catalogue `prix_vente_ht`) | 263.24 € HT | 168.35 € HT |

## Expected pricing (my reading of the rules — check against the app's own logic)

Rules used: `documents/grille_tarifaire_2026.md` (Lyon: travel 69 € HT flat, labour 86 € HT/h, billed per
half-hour started, 1 h minimum; parts at catalogue selling price) and `documents/conditions_contrats_2026.md`
(Confort: travel included, labour included, parts billed).

| | Sheet A (Confort) | Sheet B (no contract) |
|---|---|---|
| Travel | 0 (included) | 69.00 |
| Labour | 0 (included) — 75 min would be 1.5 h | 105 min → 2.0 h × 86 = 172.00 |
| Parts | 263.24 | 168.35 |
| **Total HT** | **263.24 €** | **409.35 €** |
| Total TTC at 20 % VAT | 315.89 € | 491.22 € |

## Regenerating

`make.cjs.txt` is a copy of the generator (Node + playwright-core + installed Chrome). It was run from the
session scratchpad (it requires `../node_modules/playwright-core`), so adjust that path before re-running.
