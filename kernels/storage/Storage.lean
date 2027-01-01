import Std

/-!
Fabric1 shared storage. A junction can keep its own inventory or descend to
its installed children. A forest of children is a product, with the first
child changing fastest. Natural numbers are unbounded. The two round trips
prove that each structural choice has exactly one index in range. Equal
opening inventory is a separate, conditional property. None of these
results assumes identical dynamics after replacing a shared store.
-/
namespace Fabric1.Storage

inductive Shape
  | bank (opening : Int)
  | junction (opening : Int) (children : Shape)
  | beside (left right : Shape)

open Shape

def size : Shape → Nat
  | bank _ => 1
  | junction _ d => size d + 1
  | beside l r => size l * size r

def Choice : Shape → Type
  | bank _ => Unit
  | junction _ d => Option (Choice d)
  | beside l r => Choice l × Choice r

def rank : (s : Shape) → Choice s → Nat
  | bank _, _ => 0
  | junction _ _, none => 0
  | junction _ d, some x => (rank d x).succ
  | beside l r, (x,y) => rank l x + size l * rank r y

def decode : (s : Shape) → Nat → Choice s
  | bank _, _ => ()
  | junction _ _, 0 => none
  | junction _ d, i+1 => some (decode d i)
  | beside l r, i => (decode l (i % size l), decode r (i / size l))

theorem positive (s : Shape) : 0 < size s := by
  induction s with
  | bank _ => exact Nat.zero_lt_one
  | junction _ _ _ => exact Nat.zero_lt_succ _
  | beside _ _ hl hr => exact Nat.mul_pos hl hr

theorem inRange (s : Shape) (x : Choice s) : rank s x < size s := by
  induction s with
  | bank _ => exact Nat.zero_lt_one
  | junction q d ih =>
    change Option (Choice d) at x
    cases x with
    | none => exact Nat.zero_lt_succ _
    | some p => exact Nat.succ_lt_succ (ih p)
  | beside l r hl hr =>
    change Choice l × Choice r at x
    obtain ⟨a,b⟩ := x
    apply Nat.lt_of_lt_of_le _ (Nat.mul_le_mul_left (size l) (Nat.succ_le_of_lt (hr b)))
    change rank l a + size l * rank r b < size l * (rank r b).succ
    rw [Nat.mul_succ, Nat.add_comm (rank l a)]
    exact Nat.add_lt_add_left (hl a) _

theorem recoverChoice (s : Shape) (x : Choice s) : decode s (rank s x) = x := by
  induction s with
  | bank _ =>
    change Unit at x
    cases x
    rfl
  | junction q d ih =>
    change Option (Choice d) at x
    cases x with
    | none => rfl
    | some p =>
      change some (decode d (rank d p)) = some p
      exact congrArg some (ih p)
  | beside l r hl hr =>
    change Choice l × Choice r at x
    obtain ⟨a,b⟩ := x
    have h := inRange l a
    simp only [rank, decode, Nat.add_mul_mod_self_left, Nat.mod_eq_of_lt h,
      Nat.add_mul_div_left _ _ (positive l), Nat.div_eq_of_lt h, Nat.zero_add, hl, hr]
    rfl

theorem recoverIndex (s : Shape) (i : Nat) (h : i < size s) : rank s (decode s i) = i := by
  induction s generalizing i with
  | bank _ =>
    have small : i < 1 := h
    change 0 = i
    omega
  | junction q d ih =>
    cases i with
    | zero => rfl
    | succ n =>
      exact congrArg Nat.succ (ih n (Nat.lt_of_succ_lt_succ h))
  | beside l r hl hr =>
    have bound : i / size l < size r := by
      apply (Nat.div_lt_iff_lt_mul (positive l)).mpr
      rw [Nat.mul_comm]
      exact h
    change rank l (decode l (i % size l)) + size l * rank r (decode r (i / size l)) = i
    rw [hl _ (Nat.mod_lt i (positive l)), hr _ bound]
    exact Nat.mod_add_div i (size l)

def installed : Shape → Int
  | bank q => q
  | junction q _ => q
  | beside l r => installed l + installed r

def matched : Shape → Prop
  | bank _ => True
  | junction q d => q = installed d ∧ matched d
  | beside l r => matched l ∧ matched r

def opening : (s : Shape) → Choice s → Int
  | bank q, _ => q
  | junction q _, none => q
  | junction _ d, some p => opening d p
  | beside l r, (x,y) => opening l x + opening r y

theorem sameOpening (s : Shape) (h : matched s) (x : Choice s) :
    opening s x = installed s := by
  induction s with
  | bank _ => rfl
  | junction q d ih =>
    change Option (Choice d) at x
    cases x with
    | none => rfl
    | some p => exact (ih h.2 p).trans h.1.symm
  | beside l r hl hr =>
    change Choice l × Choice r at x
    obtain ⟨a,b⟩ := x
    change opening l a + opening r b = installed l + installed r
    rw [hl h.1 a, hr h.2 b]

-- Three physical banks does not identify a design. The two middle
-- configurations of this two-level example have different addresses.
def district := junction 80 (beside (bank 40) (bank 40))
def grid := junction 160 (beside district district)
example : size grid = 5 := by decide
theorem gridMatched : matched grid := by simp [grid, district, matched, installed]
example : ∀ i, opening grid (decode grid i) = 160 :=
  fun i => sameOpening grid gridMatched (decode grid i)
example : opening (junction 10 (bank 14)) (some ()) ≠ 10 := by decide

end Fabric1.Storage
