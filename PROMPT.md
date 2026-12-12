# The build prompt

This is the prompt the prototype was built from. It is written to be handed to a strong coding model as-is.

---

## Role

You are a senior product designer and front-end engineer. Over a long career you have shipped consumer apps, and you have worked next to interior designers. You are building a hackathon prototype that judges will use live, on a laptop and on a phone. It has to work the first time, every time, with no setup and no network-dependent assets.

## The product, in one sentence

**Plumb** turns a photo of your room into a furnished room: String agents search real furniture stores against your constraints, you place true-to-size 3D pieces into the photo, watch your budget as you go, and String places the orders across every store for you.

The name comes from the plumb line, a weighted string builders use to find true vertical. A string that tells you what's true is the brand, and it's a nod to the String platform. Tagline: *Measure twice. Buy once.*

## Who it's for and the one job

People furnishing a room they actually live in. Today they have 14 tabs open across IKEA, Room & Board, West Elm and Article, a spreadsheet for the budget, and no idea if the sofa will fit or look right against their floor. Plumb gives them one place: see it in the room, know what it costs, buy it.

## The flow (one continuous workspace, never a wizard of dead pages)

1. **Photo.** Upload or take a photo (`capture="environment"` on mobile). Offer a built-in sample room so a judge can try it in two seconds.
2. **Room read.** Analyze the photo locally: run k-means on downsampled pixels to get the dominant colors. Take the wall color from the upper region and the floor color from the lower region, then measure light level and warmth. Say it plainly and honestly ("Walls read as warm white, floor as mid oak, bright warm light"). Use the result to pre-fill the brief and to tint the 3D lighting so models sit in the photo's light.
3. **Floor fit.** Overlay a perspective grid and let the user line it up with their floor using camera height and tilt. This is what makes the 3D placement believable.
4. **The brief.** Room type, style, colors (pre-filled from the photo, editable), total budget, delivery ZIP, and which stores to search. These are the String constraints.
5. **String search.** Show the agent working as a live, honest run log: one String agent per store, reporting what it checked and what it kept. Results come back ranked, each with plain reasons ("Under your $600 line", "Pairs with your oak floor", "Ships to 10003 in about 6 days"). String also proposes a **suggested set**: the best piece per category that fits the total budget, placeable in one click.
6. **Place in room.** True-scale 3D models (built procedurally in three.js, colored to the actual product) sit on the calibrated floor with contact shadows. Drag to move, rotate with handles or the keyboard, delete, swap. Selecting a model in the room selects its line in the schedule, and the reverse works too.
7. **Basket as an FF&E schedule.** Interior designers track a room in an FF&E (furniture, fixtures & equipment) schedule. Each line gets a tag (SO-01 sofa, LT-01 lighting), a description, a source, dimensions, qty and cost. Use that format: it's the real artifact of the trade. The budget is a **tape measure**: a ruled strip that fills as you add pieces and turns red-chalk red when you go over.
8. **Checkout by String.** Group the basket into one order per store. The user confirms their address and payment once. String agents then run each store's checkout in parallel, with a step log per store (cart, shipping, payment, confirmation) and a purchase order number at the end. Never take a real card number in the prototype. Use a clearly marked demo card.

## String integration

All agent work goes through one adapter, `src/lib/string.js`, with two calls: `search(brief)` and `checkout(orders)`. Both stream events (`{store, step, message}`) to the UI. If `VITE_STRING_ENDPOINT` is set, they POST to that String agent's HTTP trigger. Otherwise they run a faithful simulation against a bundled sample catalog, with realistic timing, partial results and per-store progress. The UI always says which mode it's in. Mark sample listings as sample data.

## Design contract (non-negotiable)

Every visual choice has to trace back to the subject: carpentry, drafting, and the designer's spec sheet. It must not look AI-generated.

- **Palette, from the job site:** plaster `#F6F6F3` (paper), graphite `#1C1E1D` (ink), muted `#6B6E6A`, rule `#DCDCD6`, **chalk-line blue `#1F4CC9`** as the single accent (primary action, selection, focus, the plumb line), **red chalk `#C23B22`** used only for over-budget and errors, and brass `#B0843A` used only in the plumb-bob mark.
- **Banned:** purple, gradients, glows, glassmorphism, cream plus terracotta, italic-serif accent words, emoji, sparkle "AI" icons, ALL-CAPS mono eyebrows, three equal icon cards, entrance fade-ups, invented stats or testimonials.
- **Type:** one grotesque family (Schibsted Grotesk, bundled locally) with tabular figures for every price and dimension. Fixed scale: 12 / 14 / 16 / 20 / 28 / 40.
- **Space:** 4 / 8 / 12 / 16 / 24 / 40.
- **Shape:** 6px radius on controls, 10px on panels, nothing pill-shaped except tags. Borders or shadows, never both.
- **Motion:** only in response to the user (a dragged model, a log line arriving, the tape filling).
- **Structure:** tables for tabular things (the schedule, the orders), lists for results, hierarchy from size and spacing, not boxes inside boxes.
- **Copy:** sentence case, specific verbs ("Place in room", "Send String to search", "Place 3 orders"), the trade's vocabulary (FF&E, tag, lead time, PO), no filler words, no two-beat slogans except the brand line.

## Quality bar

- Every state is designed: empty, loading, error, over budget, nothing found, no WebGL.
- Full keyboard support in the room (arrows to nudge, R to rotate, Delete to remove, Esc to deselect) and visible focus rings.
- Works on a phone: the workspace stacks, and touch dragging works.
- State persists in localStorage (photo, calibration, brief, basket, placements), so a refresh loses nothing.
- Zero console errors. Build passes. Test the full flow in a real browser before calling it done.
