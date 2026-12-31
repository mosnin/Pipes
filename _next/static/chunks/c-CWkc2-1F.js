import{c as e,d as t,f as n,i as r,s as i}from"./c-BdmbbsPp.js";import{d as a}from"./c-B7-cZAQN.js";const o=`fabric1.measurement-proof.v1`,s=n().regex(/^(0|[1-9][0-9]{0,24})$/),c=e().int().min(0).max(767),l=r(c.max(511)).min(1).max(512),u=t({format:i(o),source:n().regex(/^fs_[a-f0-9]{64}$/),expected:n().regex(/^fx_[a-f0-9]{64}$/),target:s,passes:s,prices:r(e().int().min(0).max(1e9)).max(512),root:c,nodes:r(r(c).min(1).max(513)).min(1).max(768),optimum:t({cost:e().int().min(0).max(512e9),chosen:l,required:r(l).min(1).max(32)}).optional()});function d(e){let t=e.trace?.panel;(!t||t.status!==`optimal`&&t.status!==`overlap`||!t.circuit)&&a(`Select a smaller conclusive measurement plan first.`);let n={format:o,source:e.source,expected:e.expected,target:t.id,passes:e.root.fit.count,...t.circuit};if(t.status===`overlap`)return{...n,prices:t.common.map(()=>0)};let r=t.selected.map(e=>t.candidates.findIndex(t=>t.path===e.path&&t.proposed===e.proposed));return{...n,prices:t.candidates.map(e=>e.cost),optimum:{cost:t.cost,chosen:r,required:t.evidence.map(e=>e.different)}}}function f(e){let t=`Choose a smaller, well-formed measurement certificate.`;JSON.stringify(e)?.length>6e4&&a(t);let n=u.safeParse(e);n.success||a(t);let r=n.data;r.nodes.length<=r.root&&a(t);let i=e=>String(e);function o(e){return(new Set(e).size!==e.length||e.some(e=>e>=r.prices.length))&&a(t),`[`+e.map(e=>`(`+i(e)+`, `+i(r.prices[e])+`)`).join(`, `)+`]`}let s=[],c=[],l=r.nodes.map(([e,...n],r)=>{let l;if(e===0)l=`.leaf `+o(n),s.push(1n),c.push(1);else{let[o,u]=n;(n.length!==2||o>=r||u>=r||e>2)&&a(t),l=(e===1?`.choice `:`.pair `)+`f`+i(o)+` f`+i(u),s.push(e===1?s[o]+s[u]:s[o]*s[u]),c.push(1+Math.max(c[o],c[u]))}return(c[r]>224||s[r]>10n**25n)&&a(t),`def f`+i(r)+` : Family := `+l}).join(`
`);String(s[r.root])!==r.passes&&a(`The passing population changed.`);let d=m+`
-- Source ${r.source}
-- Study ${r.expected}
-- Target ${r.target}
namespace MeasurementCertificate
open Measurement
set_option maxRecDepth 12000
set_option maxHeartbeats 5000000

${l}
def passes := f${r.root}

theorem population : count passes = ${r.passes} := by decide +kernel
`;if(!r.optimum)d+=`
theorem blind (q : Panel) : ¬ separates q passes :=
  impossible passes (by decide +kernel) q
`;else{let{cost:e,chosen:t,required:n}=r.optimum,i=[...n].sort((e,t)=>e.length-t.length),s=0;function c(e,t){if(++s>8192&&a(`Too many branches for an interactive minimum proof.`),!e.length)return t<=0;let[n,...i]=e;return n.every(e=>c(i.filter(t=>!t.includes(e)),t-r.prices[e]))}let l=i.map(o),u=o(t);t.reduce((e,t)=>e+r.prices[t],0)===e&&c(i,e)||a(`The cost does not match the required readings.`),d+=`
def chosen : Panel := ${u}
def cuts : List Panel := [
  ${l.join(`,
  `)}]

theorem optimal :
    separates chosen passes ∧ bill chosen = ${e} ∧
    ∀ q, separates q passes → ${e} ≤ bill q :=
  minimum passes chosen ${e} cuts (by decide +kernel) (by decide +kernel)
    (by decide +kernel) (by decide +kernel)
`}return d+`
end MeasurementCertificate
`}function p(e){return f(d(e))}const m=`import Std

/-!
# Distinguishing a target from a family of passing starts

A leaf lists the channels whose closed ranges are disjoint from the target.
Its keys pair each channel number with the cost of using it. A choice is a
disjoint union of starts. A pair is the Cartesian product of two compatible
families. The simulated families and interval comparisons are inputs.
-/

namespace Measurement

abbrev Key := Nat × Nat
abbrev Panel := List Key
inductive Family where
  | leaf (different : Panel)
  | choice (left right : Family)
  | pair (left right : Family)

def count : Family → Nat
  | .leaf _ => 1
  | .choice a b => count a + count b
  | .pair a b => count a * count b

/-- At least one complete passing start could give the same readings. -/
def possible (read : Key → Bool) : Family → Prop
  | .leaf xs => ∀ x ∈ xs, read x = false
  | .choice a b => possible read a ∨ possible read b
  | .pair a b => possible read a ∧ possible read b

/-- A product is separated precisely when one entire factor is separated. -/
def covers (read : Key → Bool) : Family → Bool
  | .leaf xs => xs.any read
  | .choice a b => covers read a && covers read b
  | .pair a b => covers read a || covers read b

theorem exactCover (r : Key → Bool) (g : Family) :
    covers r g = true ↔ ¬ possible r g := by
  induction g with
  | leaf xs => simp [covers, possible]
  | choice a b ha hb => simp [covers, possible, ha, hb]
  | pair a b ha hb =>
    rw [covers, possible, Bool.or_eq_true, ha, hb]
    by_cases hit : possible r a <;> simp [hit]

theorem weaker (g : Family) (p q : Key → Bool) (h : ∀ x, p x = true → q x = true)
    (e : covers p g = true) : covers q g = true := by
  induction g with
  | leaf xs =>
    simp only [covers, List.any_eq_true] at e ⊢
    obtain ⟨x, hx, hp⟩ := e
    exact ⟨x, hx, h x hp⟩
  | choice a b ha hb =>
    simp only [covers, Bool.and_eq_true] at e ⊢
    exact ⟨ha e.1, hb e.2⟩
  | pair a b ha hb =>
    simp only [covers, Bool.or_eq_true] at e ⊢
    exact Or.imp ha hb e

def separates (p : Panel) (g : Family) := ¬ possible p.contains g

theorem impossible (g : Family) (e : covers (fun _ => true) g = false)
    (p : Panel) : ¬ separates p g := by
  intro hp
  have h := weaker g p.contains (fun _ => true) (fun _ _ => rfl)
    ((exactCover p.contains g).mpr hp)
  simp [e] at h

def required (g : Family) (xs : List Panel) : Bool :=
  xs.all (fun row => !covers (fun j => !row.contains j) g)

def meets (p : Panel) (xs : List Panel) :=
  ∀ row ∈ xs, ∃ j ∈ row, j ∈ p

theorem necessary (g : Family) (p : Panel) (xs : List Panel)
    (need : required g xs = true) (hp : separates p g) : meets p xs := by
  intro row hrow
  have blocked := List.all_eq_true.mp need row hrow
  apply Classical.byContradiction
  intro no
  have sub : ∀ j, p.contains j = true → (!row.contains j) = true := by
    intro j hj
    have miss : j ∉ row := fun mem => no ⟨j, mem, List.contains_iff_mem.mp hj⟩
    simp [miss]
  have h := weaker g _ _ sub ((exactCover p.contains g).mpr hp)
  rw [h] at blocked
  contradiction

def bill : Panel → Nat
  | [] => 0
  | j :: rest => j.2 + bill rest

theorem deduct (p : Panel) (x : Key) (mem : x ∈ p) :
    bill (p.erase x) + x.2 = bill p := by
  induction p with
  | nil => simp at mem
  | cons y ys ih =>
    by_cases same : y = x
    · subst y
      simp [bill, Nat.add_comm]
    · have ne : x ≠ y := Ne.symm same
      have tail : x ∈ ys := (List.mem_cons.mp mem).resolve_left ne
      simp [same, bill, Nat.add_assoc, ih tail]

/-- Each branch pays for a channel from one necessary row. Rows already
covered by it disappear before the next payment. Fuel exhaustion fails. -/
def lower : Nat → Nat → List Panel → Bool
  | 0, bound, _ => bound == 0
  | _ + 1, bound, [] => bound == 0
  | fuel + 1, bound, row :: rows =>
    row.all (fun j => lower fuel (bound - j.2) (rows.filter fun r => !r.contains j))

theorem enough (fuel bound : Nat) (xs : List Panel) (p : Panel)
    (ok : lower fuel bound xs = true) (hp : meets p xs) : bound ≤ bill p := by
  induction fuel generalizing bound xs p with
  | zero =>
    simp [lower] at ok
    simp [ok]
  | succ fuel ih =>
    cases xs with
    | nil =>
      simp [lower] at ok
      simp [ok]
    | cons row rows =>
      obtain ⟨x, hx, mem⟩ := hp row (by simp)
      have step := List.all_eq_true.mp ok x hx
      have next : meets (p.erase x) (rows.filter fun r => !r.contains x) := by
        intro r hr
        obtain ⟨inside, outside⟩ := List.mem_filter.mp hr
        obtain ⟨y, hy, py⟩ := hp r (List.mem_cons_of_mem _ inside)
        have diff : y ≠ x := by
          rintro rfl
          simp [hy] at outside
        exact ⟨y, hy, (List.mem_erase_of_ne diff).mpr py⟩
      have recStep := ih _ _ _ step next
      have cost := deduct p x mem
      omega

theorem minimum (g : Family) (p : Panel) (cost : Nat) (xs : List Panel)
    (win : covers p.contains g = true) (paid : bill p = cost)
    (need : required g xs = true) (bound : lower xs.length cost xs = true) :
    separates p g ∧ bill p = cost ∧ ∀ q, separates q g → cost ≤ bill q := by
  refine ⟨(exactCover p.contains g).mp win, paid, ?_⟩
  intro q hq
  exact enough _ _ xs q bound (necessary g q xs need hq)

end Measurement
`;export{p as measurementProof};