/** Thai explanations for the default categories created for every new user. */
const DEFAULT_DESCRIPTIONS: Record<string, string> = {
  Salary: "เงินเดือน รายได้ประจำจากงานที่ทำ",
  Freelance: "รายได้จากงานอิสระ งานจ้างรายครั้ง",
  "Transfer Received": "เงินที่มีคนโอนเข้ามา",
  "Other Income": "รายได้อื่น ๆ ที่ไม่เข้าหมวดอื่น",
  Food: "ค่าอาหาร มื้อหลัก ข้าว กับข้าว",
  Drinks: "ค่าเครื่องดื่ม กาแฟ ชา น้ำ",
  Transportation: "ค่าเดินทาง รถสาธารณะ แท็กซี่ ค่าทางด่วน",
  Fuel: "ค่าน้ำมันรถ ค่าเติมแก๊ส",
  Shopping: "ช้อปปิ้ง ซื้อของใช้ เสื้อผ้า ของออนไลน์",
  Entertainment: "ความบันเทิง ดูหนัง เกม สตรีมมิง",
  Bills: "ค่าบิล น้ำ ไฟ เน็ต โทรศัพท์",
  Accommodation: "ค่าที่พัก ค่าเช่า ค่าห้อง",
  Healthcare: "ค่ารักษาพยาบาล ยา ค่าหมอ",
  "Other Expenses": "ค่าใช้จ่ายอื่น ๆ ที่ไม่เข้าหมวดอื่น",
};

/** "Food" -> "Food (ค่าอาหาร …)". Custom categories have no description and keep their own name. */
export function categoryLabel(name: string): string {
  const description = DEFAULT_DESCRIPTIONS[name];
  return description ? `${name} (${description})` : name;
}
