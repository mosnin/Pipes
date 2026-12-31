import{c as e,d as t,f as n,i as r,p as i,s as a}from"./c-BdmbbsPp.js";import{d as o,r as s,t as c}from"./c-B7-cZAQN.js";const l=t=>e().int().min(0).max(t),u=t({format:a(`fabric1.allowance.bound.v1`),expected:n().regex(/^fa_[a-f0-9]{64}$/),limit:l(s),maximum:l(s).nullable(),rows:r(i([e().int().min(-1).max(c.parts),l(s),l(1),l(1)])).min(1).max(c.parts+1)});function d(e){return e.result.state===`incomplete`&&o(`Complete the retained reservations before requesting a proof.`),{format:`fabric1.allowance.bound.v1`,expected:e.expected,limit:e.plan.limit,maximum:e.result.maximum,rows:e.plan.parts.map(e=>[e.parent,e.own,Number(e.exclusive),Number(e.selected)])}}function f(e){let t=u.safeParse(e);if(!t.success)return o(`Choose a bounded or blocked allowance ledger.`);let{rows:n,expected:r,limit:i,maximum:a}=t.data,s=n.map(()=>[]),l=[0];for(let e=0;e<n.length;e++){let t=n[e][0];(e===0?t!==-1:t<0||t>=e)&&o(`Invalid parent in allowance ledger.`),e&&(l[e]=l[t]+1,l[e]>c.depth&&o(`The allowance hierarchy is too deep.`),s[t].push(e))}n.some(e=>e[3])||o(`Missing allowance targets.`);function d(e,t){if(e.length===1)return e[0];let n=Math.ceil(e.length/2);return`(.`+(t?`either`:`both`)+` `+d(e.slice(0,n),t)+` `+d(e.slice(n),t)+`)`}function f(e){let[,t,r,i]=n[e],a=[];return t&&a.push(`(.fixed `+t+`)`),i&&a.push(`(.copy `+e+`)`),s[e].length&&a.push(d(s[e].map(f),!!r)),a.length?d(a,!1):`(.fixed 0)`}function m(e,t){let[,r,i,a]=n[e];return r+t*a+s[e].reduce((e,n)=>{let r=m(n,t);return i?Math.max(e,r):e+r},0)}(a!==null&&m(0,a)>i||m(0,a===null?0:a+1)<=i)&&o(`The proposed boundary does not hold for this ledger.`);let h=a===null?`theorem impossible (x : Nat) : ¬ Covers system `+i+` x :=
  blocked system `+i+` (by decide +kernel) x

#print axioms impossible`:`theorem tight (x : Nat) : Covers system `+i+` x ↔ x ≤ `+a+` :=
  cutoff system `+i+` `+a+` (by decide +kernel) (by decide +kernel) x

#print axioms tight`;return p+`
namespace Fabric1.Allowance

-- `+r+`
set_option maxRecDepth 12000
set_option maxHeartbeats 5000000

def system : Load :=
  `+f(0)+`

`+h+`

end Fabric1.Allowance
`}const p=`import Std

/-!
# Uniform resource bounds for a family of installed subsystems

Use a different natural-valued charge for each selected installation.
The environment adds concurrent charges and takes a maximum for mutually
exclusive children. A parent's own demand stays outside the maximum.
These statements assume the projected tree and overlap rules are accurate.
-/
namespace Fabric1.Allowance

inductive Load where
  | fixed (amount : Nat)
  | copy (index : Nat)
  | both (left right : Load)
  | either (left right : Load)

def peak (f : Nat → Nat) : Load → Nat
  | .fixed n => n
  | .copy i => f i
  | .both a b => peak f a + peak f b
  | .either a b => max (peak f a) (peak f b)

def Covers (system : Load) (budget allowance : Nat) : Prop :=
  ∀ f : Nat → Nat, (∀ i, f i ≤ allowance) → peak f system ≤ budget

theorem monotone (system : Load) (f g : Nat → Nat) (h : ∀ i, f i ≤ g i) :
    peak f system ≤ peak g system := by
  induction system with
  | fixed _ => exact Nat.le_refl _
  | copy i => exact h i
  | both _ _ l r => exact Nat.add_le_add l r
  | either _ _ l r => simp only [peak]; omega

/-- The uniform assignment is itself permitted. It dominates every vector
    of independently chosen amounts up to the proposed allowance. -/
theorem uniform (system : Load) (budget allowance : Nat) :
    Covers system budget allowance ↔ peak (fun _ => allowance) system ≤ budget := by
  constructor
  · intro h
    exact h (fun _ => allowance) (fun _ => Nat.le_refl _)
  · intro h f bound
    exact Nat.le_trans (monotone system f (fun _ => allowance) bound) h

theorem cutoff (system : Load) (budget maximum : Nat)
    (ok : peak (fun _ => maximum) system ≤ budget)
    (over : budget < peak (fun _ => maximum + 1) system) (x : Nat) :
    Covers system budget x ↔ x ≤ maximum := by
  rw [uniform]
  constructor
  · intro passed
    by_cases h : maximum + 1 ≤ x
    · have above := monotone system (fun _ => maximum + 1) (fun _ => x) (fun _ => h)
      omega
    · omega
  · intro h
    exact Nat.le_trans (monotone system (fun _ => x) (fun _ => maximum) (fun _ => h)) ok

theorem blocked (system : Load) (budget : Nat)
    (over : budget < peak (fun _ => 0) system) (x : Nat) :
    ¬ Covers system budget x := by
  intro h
  exact Nat.not_le_of_lt over (h (fun _ => 0) (fun _ => Nat.zero_le x))

end Fabric1.Allowance
`;export{d as ledger,f as render};