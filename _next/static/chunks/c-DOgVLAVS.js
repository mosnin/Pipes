import{c as e,d as t,f as n,i as r,p as i,s as a}from"./c-BdmbbsPp.js";import{d as o,r as s}from"./c-B7-cZAQN.js";const c=e().int().min(0).max(2**30-1),l=n().regex(/^(0|[1-9][0-9]{0,24})$/),u=i([c,l,l,l,l]),d=t({leaves:r(r(u).max(128)).min(1).max(32),masks:r(i([c,c])).max(31)});function f(e,t=!1){let n=0;for(let r=0;r<30;r+=3){let i=e>>>r&7;(t?i===7:i!==7&&i!==0)&&o(`Invalid state mask.`),i&&(n|=7<<r)}return n}const p=e=>`⟨`+e.join(`, `)+`⟩`;function m(e,t){let n=[],r=[`-- The input for each coupled block is a list of disjoint sets of cases.
-- Three bits represent one common condition. Zero is an absent label.
-- The overlap mask selects the labels shared by both incoming sets.
-- The retained mask keeps only labels needed outside the current scope.
namespace Conditions

abbrev Slice := Nat × Tally
abbrev Table := List Slice

def plus (a b : Tally) : Tally :=
  ⟨a.total + b.total, a.unknown + b.unknown,
   a.failed + b.failed, a.eligible + b.eligible⟩

theorem add_valid (a b : Tally) (ha : Valid a) (hb : Valid b) : Valid (plus a b) := by
  unfold Valid at *
  simp only [plus]
  omega

def total (s : Table) : Tally :=
  s.foldl (fun acc r => plus acc r.2) ⟨0,0,0,0⟩

def collect (key : Nat) (amount : Tally) : Table → Table
  | [] => [(key, amount)]
  | p :: rest =>
    if p.1 = key then (key, plus p.2 amount) :: rest
    else p :: collect key amount rest

def project (overlap kept : Nat) (left right : Table) : Table :=
  left.foldl (fun table a =>
    right.foldl (fun t b =>
      if (a.1 &&& overlap) = (b.1 &&& overlap) then
        collect ((a.1 ||| b.1) &&& kept) (combine a.2 b.2) t
      else t) table) []

end Conditions
`],i=[],a=0,s=0,c=0,l=0,u=0;function d(e,t){let n=`states`+c++;return u+=e.size,u>600&&o(`Narrow the shared conditions before requesting a certificate.`),r.push(`def `+n+` : Conditions.Table := [`+[...e.entries()].map(([e,t])=>`(`+e+`, `+p(t)+`)`).join(`, `)+`]`),{id:n,rows:e,support:t}}function m(){let e=/* @__PURE__ */ new Map,n=t.leaves[a++];n||o(`Missing conditional population.`);let r;for(let[t,...i]of n){let n=f(t,!0);(e.has(t)||r!==void 0&&n!==r)&&o(`Inconsistent conditional state keys.`);let a=i.map(BigInt);(!a[0]||a[0]>128n||a[0]!==a[1]+a[2]+a[3])&&o(`Check the block populations.`),e.set(t,a),r=n}let s=d(e,r);return i.push(`(`+s.id+`.all fun r => decide (Valid r.2)) = true`),s}function h(e,n){let i=t.masks[s++];i||o(`Missing shared condition masks.`);let[a,c]=i.map(e=>f(e)),u=e.support,p=n.support;u!==void 0&&p!==void 0&&((u&p)!==a||(c&(u|p))!==c||(c&(u^p))!==(u^p))&&o(`Condition masks disagree with the boundary labels.`),l+=e.rows.size*n.rows.size,l>1600&&o(`Use fewer shared states for the certificate.`);let m=/* @__PURE__ */ new Map;for(let[t,r]of e.rows)for(let[e,i]of n.rows){if((t&a)!==(e&a))continue;let n=(t|e)&c,o=m.get(n)??[0n,0n,0n,0n],s=r[0]*i[0],l=r[3]*i[3],u=(r[0]-r[1])*(i[0]-i[1]);o[0]+=s,o[1]+=s-u,o[2]+=u-l,o[3]+=l,m.set(n,o)}let h=d(m,c);return r.push(`theorem step`+s+` : `+h.id+` = Conditions.project `+a+` `+c+` `+e.id+` `+n.id+` := by decide +kernel`),h}for(let[t,a]of e.entries()){a.children>n.length&&o(`Check child counts.`);let e=a.children?n.splice(n.length-a.children).reduce(h):m(),s=`g`+t;r.push(`def `+s+` : Tally := `+p([a.selected,a.unknown.count,a.local.count,a.eligible])),i.push(s+` = Conditions.total `+e.id,`Valid `+s),n.push(e)}return(n.length!==1||a!==t.leaves.length||s!==t.masks.length||n[0].support)&&o(`Expected one closed system with all condition tables consumed.`),{root:`g`+(e.length-1),defs:r.join(`
`),proof:i.join(` ∧
    `)}}const h=n().regex(/^(0|[1-9][0-9]{0,24})$/),g=e().int().min(0),_=r(g.max(s)).max(16),v=`fabric1.joint-proof.v1`,y=t({format:a(v),source:n().regex(/^fs_[a-f0-9]{64}$/),expected:n().regex(/^fx_[a-f0-9]{64}$/),base:_,chosen:_,baseline:h,fit:h,held:h,tree:r(i([g.max(96),h,h,h,h])).min(1).max(96),relations:d.optional(),totals:r(i([r(g).max(16),h])).max(320),spend:i([g.max(1e9),r(g.min(1).max(1e6)).min(1).max(16),g.max(1e9)]).optional()});function b(e){let t=e.investment;return{format:v,source:e.source,expected:e.expected,base:e.pools.map(e=>e.limit),chosen:e.pools.map(e=>e.proposed),baseline:e.baseline.count,fit:e.root.fit.count,held:e.root.held.count,tree:e.groups.map(e=>[e.children,e.selected,e.unknown.count,e.local.count,e.eligible]),totals:e.buckets.map(e=>[e.values,e.count]),...e.coupling?{relations:e.coupling.evidence}:{},...t?{spend:[t.budget,t.price,t.selected.cost]}:{}}}function x(e){let t=y.safeParse(e);t.success||o(`Check the proof ledger. Use at most 96 groups and 320 totals.`);let{base:n,chosen:r,baseline:i,fit:a,held:s,tree:c,totals:l,spend:u,source:d,expected:f}=t.data;return(r.length!==n.length||l.some(([e,t])=>e.length!==n.length||t===`0`)||u&&u[1].length!==n.length)&&o(`Check the demand vectors and prices.`),l.length*Math.max(1,n.length)>1200&&o(`Use at most 1,200 demand coordinates for a proof.`),new Set(l.map(([e])=>e.join(`,`))).size!==l.length&&o(`Merge repeated demand totals.`),{source:d,expected:f,groups:c.map(([e,t,n,r,i])=>({children:e,selected:t,unknown:{count:n},local:{count:r},eligible:i})),pools:n.map((e,t)=>({limit:e,proposed:r[t]})),buckets:l.map(([e,t])=>({values:e,count:t})),investment:u?{budget:u[0],price:u[1],selected:{cost:u[2],fit:a}}:void 0,relations:t.data.relations,baseline:{count:i},root:{fit:{count:a},held:{count:s}}}}function S(e){return typeof e==`number`&&!(Number.isSafeInteger(e)&&e>=0)&&o(`Use a nonnegative integer.`),/^(0|[1-9][0-9]{0,24})$/.test(String(e))||o(`Invalid count for a Lean proof.`),String(e)}const C=e=>`vec [`+e.map(S).join(`, `)+`]`;function w(e){if(e.relations)return m(e.groups,e.relations);let t=[],n=[],r=[];for(let[i,a]of e.groups.entries()){let e=`g`+i,s=[a.selected,a.unknown.count,a.local.count,a.eligible].map(S).join(`, `);if(r.push(`def `+e+` : Tally := ⟨`+s+`⟩`),a.children){a.children>t.length&&o(`Check child counts.`);let r=t.splice(t.length-a.children).reduce((e,t)=>`(combine `+e+` `+t+`)`);n.push(e+` = `+r)}n.push(`Valid `+e),t.push(e)}return t.length!==1&&o(`Expected one root.`),{root:t[0],defs:r.join(`
`),proof:n.join(` ∧
    `)}}function T(e){let{budget:t,price:n,selected:r}=e.investment,i=e.pools.map(e=>e.limit),a=BigInt(r.fit),c=e.buckets.map(e=>({d:e.values,n:BigInt(e.count)})),l=i.map((e,t)=>Array.from(new Set(c.map(e=>e.d[t]).filter(t=>t>e))).sort((e,t)=>e-t)),u=0;function d(e,s,f){(++u>511||f>64||u*c.length*Math.max(1,e.length)>18e3)&&o(`This price certificate is large. Narrow the study or compare fixed limits.`);let p=e.reduce((e,r,a)=>Math.min(t+1,e+(r-i[a])*n[a]),0);if(p>t)return`.leaf`;let m=0n;for(let{d:e,n:t}of c)e.every((e,t)=>e<=s[t])&&(m+=t);if(m<a||m===a&&p>=r.cost)return`.leaf`;let h=-1,g=[];for(let[t,n]of l.entries()){let r=n.filter(n=>n>e[t]&&n<=s[t]);r.length>g.length&&(h=t,g=r)}h<0&&o(`The price certificate cannot establish this optimum.`);let _=g[Math.floor(g.length/2)],v=s.slice(),y=e.slice();return v[h]=_-1,y[h]=_,`(.split `+h+` `+S(_-1)+` `+d(e,v,f+1)+` `+d(y,s,f+1)+`)`}let f=d(i,i.map(()=>s),0);return{nodes:u,tree:f}}function E(e){let t=x(e),{root:n,defs:r,proof:i}=w(t),a=S(t.pools.length),o=C(t.pools.map(e=>e.limit)),c=C(t.pools.map(e=>e.proposed)),l=t.buckets.map(e=>`(`+C(e.values)+`, `+S(e.count)+`)`).join(`,
  `),u=`import Std

/-!
# Two questions about nested systems

A tally records population counts. A row records aggregate integer demands
and multiplicity after local checks. These values are inputs, not a theorem
about the source simulation. The budget proof quantifies over every integer
allocation from the original capacities through the stated ceiling.
-/

namespace Joint

structure Tally where
  total : Nat
  unknown : Nat
  failed : Nat
  eligible : Nat
  deriving DecidableEq

def Valid (a : Tally) := a.total = a.unknown + a.failed + a.eligible

instance (a : Tally) : Decidable (Valid a) := by unfold Valid; infer_instance

def combine (a b : Tally) : Tally :=
  ⟨a.total * b.total,
   a.unknown * b.total + (a.eligible + a.failed) * b.unknown,
   a.failed * (b.eligible + b.failed) + a.eligible * b.failed,
   a.eligible * b.eligible⟩

theorem conserve (a b : Tally) (ha : Valid a) (hb : Valid b) : Valid (combine a b) := by
  unfold Valid at *
  simp only [combine, ha, hb, Nat.add_mul, Nat.mul_add]
  omega

abbrev Caps (n : Nat) := Fin n → Nat
abbrev Row (n : Nat) := Caps n × Nat

variable {n : Nat}

def Below (a b : Caps n) : Prop := ∀ i, a i ≤ b i
instance (a b : Caps n) : Decidable (Below a b) := by unfold Below; infer_instance

def mass : List (Row n) → Nat
  | [] => 0
  | r :: rs => r.2 + mass rs

def score (p : Caps n) : List (Row n) → Nat
  | [] => 0
  | r :: rs => (if Below r.1 p then r.2 else 0) + score p rs

def held (p : Caps n) : List (Row n) → Nat
  | [] => 0
  | r :: rs => (if Below r.1 p then 0 else r.2) + held p rs

/-- Folding independent choices is valid for any deterministic vector rule.
    The rule carries simultaneous addition and exclusive maxima as special cases. -/
def pairs (op : Caps n → Caps n → Caps n) (a b : List (Row n)) : List (Row n) :=
  a.flatMap fun r => b.map fun s => (op r.1 s.1, r.2 * s.2)

theorem appendMass (a b : List (Row n)) : mass (a ++ b) = mass a + mass b := by
  induction a with
  | nil => simp [mass]
  | cons r a ih => simp [mass, ih, Nat.add_assoc]

theorem productMass (op : Caps n → Caps n → Caps n) (a b : List (Row n)) :
    mass (pairs op a b) = mass a * mass b := by
  have one (r : Row n) :
      mass (b.map fun s => (op r.1 s.1, r.2 * s.2)) = r.2 * mass b := by
    induction b with
    | nil => simp [mass]
    | cons s b ih => simp only [List.map_cons,mass,ih,Nat.mul_add]
  unfold pairs
  induction a with
  | nil => simp [mass]
  | cons r a ih => simp only [List.flatMap_cons,appendMass,one,ih,mass,Nat.add_mul]

/-- Merging equal signatures preserves coverage at every possible price point. -/
theorem coalesce (p r : Caps n) (s t : Nat) (rs : List (Row n)) :
    score p ((r,s) :: (r,t) :: rs) = score p ((r,s+t) :: rs) := by
  simp only [score]
  split <;> omega

theorem allocated (p : Caps n) (rows : List (Row n)) :
    score p rows + held p rows = mass rows := by
  induction rows with
  | nil => rfl
  | cons row rows ih =>
    simp only [mass, score, held]
    split <;> omega

theorem increasing (p q : Caps n) (rows : List (Row n)) (le : Below p q) :
    score p rows ≤ score q rows := by
  induction rows with
  | nil => exact Nat.le_refl _
  | cons r rows ih =>
    simp only [score]
    apply Nat.add_le_add _ ih
    by_cases h : Below r.1 p
    · have hq : Below r.1 q := fun i => Nat.le_trans (h i) (le i)
      simp [h,hq]
    · simp [h]

def bill (base price p : Caps n) : Nat :=
  ((List.finRange n).map (fun i => (p i - base i) * price i)).sum

theorem higher (base price p q : Caps n) (le : Below p q) :
    bill base price p ≤ bill base price q := by
  unfold bill
  generalize List.finRange n = indices
  induction indices with
  | nil => exact Nat.le_refl _
  | cons i is ih =>
    simp only [List.map_cons, List.sum_cons]
    exact Nat.add_le_add (Nat.mul_le_mul_right _ (Nat.sub_le_sub_right (le i) _)) ih

def edit (p : Caps n) (i : Fin n) (k : Nat) : Caps n :=
  fun j => if j = i then k else p j

inductive Cut (n : Nat) where
  | leaf
  | split (axis : Fin n) (k : Nat) (left right : Cut n)

variable (rows : List (Row n)) (base price : Caps n) (budget target paid : Nat)

/-- A box is unaffordable, cannot attain the target, or cannot improve
    on the incumbent even when cost is used as a tie breaker. -/
def audit (lo hi : Caps n) : Cut n → Bool
  | .leaf =>
    decide (budget < bill base price lo) ||
    decide (score hi rows < target) ||
    (decide (score hi rows = target) && decide (paid ≤ bill base price lo))
  | .split i k left right =>
    audit lo (edit hi i k) left && audit (edit lo i (k+1)) hi right

theorem bounds (p : Caps n) (afford : bill base price p ≤ budget)
    (tree : Cut n) (lo hi : Caps n)
    (hl : Below lo p) (hr : Below p hi)
    (ok : audit rows base price budget target paid lo hi tree = true) :
    score p rows ≤ target ∧ (score p rows = target → paid ≤ bill base price p) := by
  induction tree generalizing lo hi with
  | leaf =>
    have floor := higher base price lo p hl
    have ceiling := increasing p hi rows hr
    simp only [audit, Bool.or_eq_true, Bool.and_eq_true, decide_eq_true_eq] at ok
    omega
  | split i k l r il ir =>
    simp only [audit, Bool.and_eq_true] at ok
    by_cases h : p i ≤ k
    · apply il lo (edit hi i k) hl _ ok.1
      intro j
      by_cases e : j = i
      · simpa [edit,e] using h
      · simpa [edit,e] using hr j
    · apply ir (edit lo i (k+1)) hi _ hr ok.2
      intro j
      by_cases e : j = i
      · simp [edit,e]
        omega
      · simpa [edit,e] using hl j

end Joint

-- Source ${t.source}\n-- Joint study ${t.expected}
namespace CapacityCertificate
open Joint
set_option maxRecDepth 20000
set_option maxHeartbeats 4000000

abbrev Point := Caps ${a}
def vec (v : List Nat) : Point := fun i => v[i.val]?.getD 0

${r}
theorem nested :
    ${i} := by decide +kernel

def rows : List (Row ${a}) := [
  ${l}]
def original : Point := ${o}
def proposed : Point := ${c}

theorem withinLimits :
    mass rows = ${n}.eligible ∧
    score original rows = ${S(t.baseline.count)} ∧
    score proposed rows = ${S(t.root.fit.count)} ∧
    held proposed rows = ${S(t.root.held.count)} := by decide +kernel
`;if(t.investment){let{price:e,budget:n,selected:r}=t.investment,{tree:i,nodes:o}=T(t);u+=`
def price : Point := ${C(e)}
def ceiling : Point := fun _ => ${s}
def budget := ${S(n)}
def target := ${S(t.root.fit.count)}
def paid := ${S(r.cost)}
def tree : Cut ${a} := ${i}

theorem feasible :
    Below original proposed ∧ Below proposed ceiling ∧
    bill original price proposed = paid ∧ paid ≤ budget ∧
    score proposed rows = target := by decide +kernel

-- ${o} boxes. No assumption about a finite list of rival increases.
theorem verified :
    audit rows original price budget target paid original ceiling tree = true := by
  decide +kernel

theorem optimal (p : Point) (up : Below original p) (cap : Below p ceiling)
    (ok : bill original price p ≤ budget) :
    score p rows ≤ target ∧ (score p rows = target → paid ≤ bill original price p) :=
  bounds rows original price budget target paid p ok tree original ceiling up cap verified
`}return u+`
end CapacityCertificate
`}function D(e){return E(b(e))}export{D as jointProof};