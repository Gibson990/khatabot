import type { Bill, Flag, Item } from "../../server/src/types";

const sampleItem: Item = {
  name: "Atta (Whole Wheat)",
  qty: 20,
  unit: "kg",
  unit_price: 38
};

const sampleBill: Bill = {
  supplier: "Sharma Wholesale",
  date: "2026-11-29",
  items: [sampleItem]
};

const sampleFlag: Flag = {
  type: "price_hike",
  item: "Mustard Oil",
  detail: "Up 8% vs previous bills"
};

export default function App() {
  void sampleBill;
  void sampleFlag;

  return (
    <main style={{ fontFamily: "system-ui, sans-serif", padding: "1.5rem" }}>
      <h1>KhataBot</h1>
      <p>Kirana bill-to-reorder assistant.</p>
    </main>
  );
}
