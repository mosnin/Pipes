import Std

/-!
Integral control volumes over exact signed integer transfers. Site 0 is an
unselected environment in the executable checker. A delay has a physical
store, represented as a further site between the two visible endpoints.
The theorems do not assume acyclicity, positivity or a particular arrival
order. They do not establish numerical accuracy of a differential solver.
-/
namespace Fabric1.Balance

structure Leg where
  src : Nat
  dst : Nat
  qty : Int

def memberQty (cut : List Nat) (s : Nat) (x : Int) : Int := if s ∈ cut then x else 0
def net (cut : List Nat) (e : Leg) : Int :=
  memberQty cut e.dst e.qty - memberQty cut e.src e.qty

def total (f : α → Int) : List α → Int
  | [] => 0
  | x::xs => f x + total f xs

def flux (cut : List Nat) (xs : List Leg) := total (net cut) xs
def localChange (xs : List Leg) (s : Nat) := flux [s] xs

theorem cancels (c : List Nat) (e : Leg) (same : e.src ∈ c ↔ e.dst ∈ c) :
    net c e = 0 := by
  simp [net,memberQty,same]

theorem reverse (c : List Nat) (s t : Nat) (x : Int) :
    net c ⟨s,t,-x⟩ = net c ⟨t,s,x⟩ := by
  simp only [net,memberQty]
  repeat' first | split | omega

theorem delayed (c : List Nat) (s d t : Nat) (sent arrived : Int) :
    net c ⟨s,d,sent⟩ + net c ⟨d,t,arrived⟩ =
      memberQty c t arrived - memberQty c s sent + memberQty c d (sent-arrived) := by
  simp only [net,memberQty]
  repeat' first | split | omega

theorem sumSteps (f : α → Int) (xs ys : List α) :
    total f (xs++ys) = total f xs + total f ys := by
  induction xs with
  | nil => simp [total]
  | cons x xs ih => simp [total,ih,Int.add_assoc]

theorem adjacent (c : List Nat) (xs ys : List Leg) :
    flux c (xs++ys) = flux c xs + flux c ys := sumSteps _ _ _

theorem splitAmount (a b : List Nat) (apart : ∀ s ∈ a, s ∉ b) (s : Nat) (x : Int) :
    memberQty (a++b) s x = memberQty a s x + memberQty b s x := by
  by_cases h : s ∈ a
  · simp [memberQty,h,apart s h]
  · simp [memberQty,h]

theorem composition (a b : List Nat) (apart : ∀ s ∈ a, s ∉ b) (xs : List Leg) :
    flux (a++b) xs = flux a xs + flux b xs := by
  unfold flux
  induction xs with
  | nil => simp [total]
  | cons e es ih =>
    simp only [total,ih,net,splitAmount a b apart]
    omega

/-- Auditing a valid set of stores independently accounts for all transfers
    crossing its boundary. Parent/child duplicates must be rejected. -/
theorem cutLaw (c : List Nat) (xs : List Leg) (unique : c.Nodup) :
    total (localChange xs) c = flux c xs := by
  induction c with
  | nil =>
    simp only [total,flux]
    induction xs with
    | nil => rfl
    | cons e es h => simp [total,net,memberQty] at h ⊢; omega
  | cons s tail ih =>
    have h := List.nodup_cons.mp unique
    have apart : ∀ p ∈ [s], p ∉ tail := by simpa using h.1
    have join := composition [s] tail apart xs
    change flux (s::tail) xs = _ at join
    rw [total,ih h.2,join]
    rfl

/-- A supplied change is accepted only when every selected store reconciles.
    Merely checking the net would permit cancellation of unrelated errors. -/
theorem checkLaw (c : List Nat) (xs : List Leg) (observed : Nat → Int)
    (unique : c.Nodup) (ok : ∀ i ∈ c, observed i = localChange xs i) :
    total observed c = flux c xs := by
  rw [← cutLaw c xs unique]
  clear unique
  induction c with
  | nil => rfl
  | cons i is ih =>
    have h : ∀ j ∈ is, observed j = localChange xs j :=
      fun j hj => ok j (List.mem_cons_of_mem i hj)
    simp only [total,ok i (by simp),ih h]

def legOf (s : String) : Option Leg := do
  let [a,b,q] := s.splitOn "," | none
  return ⟨← a.toNat?,← b.toNat?,← q.toInt?⟩

def verify (line : String) : Option Nat := do
  let [selected,l,changes,expectation] := line.splitOn "|" | none
  let cut ← (selected.splitOn ",").mapM String.toNat?
  let xs ← (l.splitOn " ").mapM legOf
  let ds ← (changes.splitOn ",").mapM String.toInt?
  let expected ← expectation.toInt?
  guard (!cut.isEmpty && cut.all (fun i => i > 0 && i ≤ ds.length))
  let observed := fun i : Nat => ds[i-1]?.getD 0
  if uniq : cut.Nodup then
    if ok : cut.all (fun i => observed i == localChange xs i) = true then
      let consistent : {n : Int // n = flux cut xs} :=
        ⟨total observed cut,checkLaw cut xs observed uniq
          (by simpa [List.all_eq_true] using ok)⟩
      guard (consistent.val == expected)
      return xs.length
    else none
  else none

end Fabric1.Balance

def main : IO Unit := do
  let input ← IO.getStdin
  let mut lines := 0
  let mut legs := 0
  repeat
    let line ← input.getLine
    if line.isEmpty then break
    lines := lines + 1
    let some n := Fabric1.Balance.verify line.trimAscii.toString
      | throw (IO.userError s!"Rejected control volume {lines}")
    legs := legs + n
  if lines == 0 then throw (IO.userError "Expected at least one record")
  IO.println s!"Checked {lines} control volumes, {legs} signed transfers."
