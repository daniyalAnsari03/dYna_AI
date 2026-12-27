/**
 * In which language a person writes. The model loses it after a handoff, because tasks and tools are in
 * English and the examples are not, so the app reads it from small words and says it in the facts.
 */
export type Speech = "English" | "easy Roman Urdu" | "Urdu in Urdu script";

const words = (text: string) => new Set(text.split(" "));
/** Words that exist in both, such as "to", "is", "he", "or", "in" and "me", are in neither list. */
export const URDU = words("ko ka ki ke kay k kya kia hai hy hain hyn ho hun hoon ne nahi nahin nhi mein mei main mai se sy diya diye dia dye di kar kr karo kro krdo krna karna kiya aur wala wale wali walon walay aya aye aaya aaye aai gaya gya gaye gayi liya liye lye lia bech becha beche bechi bika biki bik udhaar udhar baqi maal kitna kitne kitni kaun kon kis konsa kaunsa sab aaj aj kal abhi hum humein mera meri mere mjhe mjhay mujhe tum aap ye yeh wo woh bhi tha thi thay thy paise paisa rakh rakho dikhao dikha batao bata btao bta nikal nikle haan jo jis lo hisaab naya nayi khareed kharid bechna chai kiraya bijli pani tankhwah kharcha munafa ghalat jama kitab dukan gahak wapas galla galle likh likho likhun pe par diyay de den dena lena lene chahiye");
export const ENGLISH = words("the are was were of from for and who how what when which where did does we our my much many show sold add give gave make made went out paid today this that with by it its not please tell his her their them everything remove take took on credit has have been buys buy anybody nobody should can could write new now never most each one two three left sells sell bought owe owes yesterday month week");

export function speechOf(text: string): Speech | null {
  if (/[\u0600-\u06FF]{2}/.test(text)) return "Urdu in Urdu script";
  let [urdu, english] = [0, 0];
  for (const word of text.toLowerCase().match(/[a-z]+/g) ?? []) {
    if (URDU.has(word)) urdu += 1;
    if (ENGLISH.has(word)) english += 1;
  }
  return urdu === english ? null : urdu > english ? "easy Roman Urdu" : "English";
}

/** Of the newest message; when that is only a name and a number, of the one before it. */
export function speechNow(newestFirst: readonly string[]): Speech | null {
  for (const text of newestFirst.slice(0, 6)) {
    const found = speechOf(text);
    if (found !== null) return found;
  }
  return null;
}
