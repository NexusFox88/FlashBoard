import { createHash } from "node:crypto";
// Bind each existing source tag to the original build revision in its published
// receipts and OCI labels. Never accept an arbitrary alternate tag or artifact.
const legacy = new Map(
  Object.entries({
    "0.6.0": "ab11ea9667635fb1ff5beb39482d6a867c68860545021f1435e4ba008db9d049",
    "0.5.0": "eaa8593e8986882855d464852fa83039b024393abe44b361da72ae26de6a2b7b",
    "0.4.3": "1a9813ca7f5205b15bef3bd85d269b9e347112781ca284498598c7503c988710",
    "0.4.2": "4f78cfabea30d11571580ebd0113e28e84c02d75d8eb98838eaf615db60aa0d5",
    "0.4.0": "01fb6842c4258d53aaaef8b91fb10482d6bb666658ab780e81a3545d4736c063",
    "0.3.3": "32ddd551c4bae9beccccddcbf04c850f5631c2655547aa6b9dec1aa2a4abf2c7",
    "0.3.2": "a7bc76b9f90253666240120de7e9b1d49b957b78173db72d2f565f66a261d01a",
    "0.3.1": "f7bdbc1b4e9755c04d46f475782bbf182c5379da636a76ae349a6e42fa613ec9",
    "0.3.0": "595234677088a0677d9e42f714eadbc829ee184b2270510ba8b5b431c1d5cc08",
    "0.2.2": "4070f6480ce96d321600f8b793741b461f258a744661e487e2426036cfdd42a0",
    "0.2.1": "0c9f0dc7da744de189a3e55df1715017f8bc1d87f2421400a854b961457e86a2",
    "0.2.0": "c6d1fd5f037c3b2c22998e2ff26e4d0c952f632040fde5f4cf19084b6508c03f",
    "0.1.3": "002a25e4f1e40993501a5c111a9bfea2a03f0d039b1d60030c3dd67618bb7efa",
    "0.1.2": "704f29726b0ded27528b476c39d30bec6f4214868a6145f9e814f07254e2a400",
    "0.1.1": "e6f841e7a4558af7b1745dbaa459c907276ad796c3cebc71dbdb26d802b9e6ac",
    "0.1.0-preview.a0122e3":
      "2a627491f9cd6f9ba9cf67dd87148e47cd8b8d8318055eadec4d9dd7b2e859f5",
    "0.1.0-preview.8697305":
      "923ccd700afc859b29a3ac84fb787b22876cddd467885f4bfe0a95480ee9f3d0",
  }),
);
export function matchesBuild(version, tag, build) {
  if (
    ![tag, build].every(
      (x) => typeof x === "string" && /^[a-f0-9]{40}$/.test(x),
    )
  )
    return false;
  return (
    tag === build ||
    legacy.get(version) ===
      createHash("sha256").update([version, tag, build].join("/")).digest("hex")
  );
}

// The 0.8.0 Trino probe needed a workflow-only change to avoid injecting two
// executors. Pin that exact public verification run. Publication, source CI
// and every downloaded image must still identify the original build.
export function matchesInstallRun(source, head, id, profile) {
  return (
    head === source ||
    (profile === "base" &&
      source === "a677ce1aea3d2cbfa8f40c6d483768236b9c3f1e" &&
      head === "4144d140b20e232d806180df0884bb1ec283a580" &&
      id === 51971171130)
  );
}
