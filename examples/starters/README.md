# React analytics starter

Use Node 22.20 or later. Run `npm ci` then `npm run dev`. The archive opens the selected dashboard. Run `npm run build` to check types and create a production build.

Edit `data.ts` for a local experiment. To use a live API, pass only the rows authorized by your backend to the relevant report. Keep credentials and the full tenant dataset off the client. These examples use synthetic data, including fictional token prices. One request ID represents one billable operation. The usage report assumes one week and treats days without requests as zero.

The sample account picker is a visual preview. For login, scoped queries, CSV download and revocation use the [signed-in application](https://nexusfox88.github.io/FlashBoard/embedded-orders.tar.gz) with Docker. The [Viewer guide](https://flashboard.mintlify.app/components#connect-a-viewer) explains how to connect an existing app.

The downloaded project includes the component source under `components/`. In the monorepo these imports resolve to the adjacent `examples/components` directory. Copy the MIT notice with the source.
