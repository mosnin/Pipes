import { planFleet } from "../../../../integrations/fabric1/fleet.mjs";

self.onmessage = ({ data }) => {
  try {
    self.postMessage(planFleet(data.book, data.request));
  } catch {
    self.postMessage(null);
  }
};
