import type {Policy} from "../sizing/policy";
import type {StudyInput} from "../study";

// The earlier reserve condition is now a design case, along with its
// mirror. Keep both new held-out cases out of the composition calculation.
export const regionsSizing={
  "fields": [
    {
      "id": "rate",
      "unit": "job/hour",
      "combine": "sum",
      "source": {
        "constant": "rate"
      }
    },
    {
      "id": "power",
      "unit": "W",
      "combine": "sum",
      "source": {
        "reservation": "power"
      }
    }
  ],
  "rules": [
    {
      "path": "north",
      "field": "rate",
      "min": 98,
      "export": "surplus"
    },
    {
      "path": "east",
      "field": "rate",
      "min": 103,
      "export": "surplus"
    },
    {
      "path": "south",
      "field": "rate",
      "min": 98,
      "export": "surplus"
    },
    {
      "path": "west",
      "field": "rate",
      "min": 103,
      "export": "surplus"
    },
    {
      "path": "",
      "field": "rate",
      "combine": "min"
    },
    {
      "path": "",
      "field": "power",
      "max": 50000
    }
  ],
  "axis": {
    "field": "rate",
    "direction": "max"
  }
} satisfies Policy;
export const regionsCases={
  "design": [
    {
      "load": 92,
      "shift": 0.03
    },
    {
      "load": 94,
      "shift": -0.03
    },
    {
      "load": 96,
      "shift": 0.05
    },
    {
      "load": 96,
      "shift": -0.05
    }
  ],
  "validation": [
    {
      "load": 94.5,
      "shift": -0.0375
    },
    {
      "load": 95.75,
      "shift": 0.042
    }
  ],
  "objective": {
    "reading": 4,
    "direction": "min"
  },
  "paired": true,
  "finer": true,
  "maxDrift": 0.01
} satisfies StudyInput;
