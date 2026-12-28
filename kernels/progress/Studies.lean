import Std

/-!
An admission model for one Fabric1 study batch. A reservation includes the
next attempted call and any remaining calls in that study. A sent request
is charged even if it fails. The accounting step occurs at dispatch, after
any observer that could cancel the call. After stopping, only active work
can release remaining reservations. No assumption on completion order.
-/
namespace Fabric1.Studies

structure Ledger where
  used : Nat
  reserved : Nat
  active : Nat
  stopped : Bool

def empty : Ledger := ⟨0,0,0,false⟩

inductive Step (budget lanes : Nat) : Ledger → Ledger → Prop where
  | admit (s : Ledger) (cost : Nat)
      (open_ : s.stopped = false) (room : s.active < lanes)
      (positive : 0 < cost) (fits : s.used + s.reserved + cost ≤ budget) :
      Step budget lanes s { s with reserved := s.reserved + cost, active := s.active + 1 }
  | send (s : Ledger) (open_ : s.stopped = false)
      (busy : 0 < s.active) (credit : 0 < s.reserved) :
      Step budget lanes s { s with used := s.used + 1, reserved := s.reserved - 1 }
  | close (s : Ledger) (unused : Nat)
      (busy : 0 < s.active) (held : unused ≤ s.reserved) :
      Step budget lanes s { s with reserved := s.reserved - unused, active := s.active - 1 }
  | stop (s : Ledger) :
      Step budget lanes s { s with stopped := true }

def Safe (budget lanes : Nat) (s : Ledger) : Prop :=
  s.used + s.reserved ≤ budget ∧ s.active ≤ lanes

theorem preserve {budget lanes : Nat} {s t : Ledger} (h : Step budget lanes s t) :
    Safe budget lanes s → Safe budget lanes t := by
  cases h <;> simp only [Safe] <;> omega

inductive Run (budget lanes : Nat) : Ledger → Ledger → Prop where
  | empty (s : Ledger) : Run budget lanes s s
  | next {s t u : Ledger} (r : Run budget lanes s t) (h : Step budget lanes t u) :
      Run budget lanes s u

theorem bounded {budget lanes : Nat} {s t : Ledger} (r : Run budget lanes s t)
    (initial : Safe budget lanes s) : Safe budget lanes t := by
  induction r with
  | empty => exact initial
  | next _ step ih => exact preserve step ih

theorem every_prefix {budget lanes : Nat} {s : Ledger} (r : Run budget lanes empty s) :
    s.used ≤ budget ∧ s.active ≤ lanes := by
  have h := bounded r (by simp [Safe, empty])
  unfold Safe at h
  omega

theorem no_refund {budget lanes : Nat} {s t : Ledger} (r : Run budget lanes s t) :
    s.used ≤ t.used := by
  induction r with
  | empty => exact Nat.le_refl _
  | next _ step ih => cases step <;> simp only <;> omega

theorem after_stop {budget lanes : Nat} {s t : Ledger} (r : Run budget lanes s t)
    (pause : s.stopped = true) :
    t.stopped = true ∧ t.used = s.used ∧ t.active ≤ s.active ∧ t.reserved ≤ s.reserved := by
  induction r with
  | empty => simp [pause]
  | next _ step ih =>
    obtain ⟨halt,calls,busy,credit⟩ := ih
    cases step with
    | admit _ live _ _ _ => exact False.elim (Bool.false_ne_true (live.symm.trans halt))
    | send live _ _ => exact False.elim (Bool.false_ne_true (live.symm.trans halt))
    | stop => exact ⟨rfl,calls,busy,credit⟩
    | close => exact ⟨halt,calls,by simp only; omega,by simp only; omega⟩

/-- Pre-declare a source and a retest for each study. A continuation
    may carry the original family size, even if fewer studies remain. -/
theorem continuation {planned pending family : Nat}
    (size : 2 * planned ≤ family) (subset : pending ≤ planned) :
    2 * pending ≤ family := by omega


/- A proof-carrying transition checker used by the executable below. Each
   successful result is a witness to the inductive step above. Input is a
   batch of natural-number traces. No IDs, payloads or trial data. -/
def advance (budget lanes : Nat) (s : Ledger) (event amount : Nat) :
    Option {t : Ledger // Step budget lanes s t} :=
  match event with
  | 1 => if h : s.stopped = false ∧ s.active < lanes ∧ 0 < amount ∧
                s.used + s.reserved + amount ≤ budget then
           some ⟨_,.admit _ _ h.1 h.2.1 h.2.2.1 h.2.2.2⟩
         else none
  | 2 => if h : s.stopped = false ∧ 0 < s.active ∧ 0 < s.reserved then
           some ⟨_,.send _ h.1 h.2.1 h.2.2⟩
         else none
  | 3 => if h : 0 < s.active ∧ amount ≤ s.reserved then
           some ⟨_,.close _ _ h.1 h.2⟩
         else none
  | 4 => some ⟨_,.stop _⟩
  | _ => none

/-- The checker cannot construct a new state without a run from zero.
    Also match the counters observed by the JavaScript caller. -/
def checkRecord (budget lanes : Nat) (r : {s : Ledger // Run budget lanes empty s})
    (fields : List Nat) : Option {s : Ledger // Run budget lanes empty s} := do
  let [event,amount,used,reserved,active] := fields | none
  let ⟨t,step⟩ ← advance budget lanes r.val event amount
  guard (t.used == used && t.reserved == reserved && t.active == active)
  return ⟨t,.next r.property step⟩

def checkTrace (line : String) : Option (Nat × Nat) := do
  let head :: records := line.splitOn ";" | none
  let [budget,lanes,calls] ← (head.splitOn ",").mapM String.toNat?
    | none
  guard (budget > 0 && lanes > 0)
  let s ← records.foldlM (fun current record => do
      let fields ← (record.splitOn ",").mapM String.toNat?
      checkRecord budget lanes current fields) ⟨empty,.empty empty⟩
  guard (s.val.active == 0 && s.val.reserved == 0 && s.val.used == calls)
  return (records.length,calls)

end Fabric1.Studies

open Fabric1.Studies

def main : IO Unit := do
  let input ← IO.getStdin
  let mut lines := 0
  let mut steps := 0
  let mut calls := 0
  repeat
    let line ← input.getLine
    if line.isEmpty then break
    lines := lines + 1
    let some (n,m) := checkTrace line.trimAscii.toString
      | throw (IO.userError s!"Invalid accounting trace on line {lines}")
    steps := steps + n
    calls := calls + m
  if lines = 0 then throw (IO.userError "Expected at least one trace")
  IO.println s!"Validated {lines} batches, {steps} transitions, {calls} attempts."
