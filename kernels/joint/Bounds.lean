import Std

/-!
# Lower bounds and infeasibility of a coordinated allocation

All coefficients, commands, right sides and nonnegative weights are integers
after clearing positive denominators. The supplied coordinate list can be as
long as needed. No finiteness assumption is made about the address type itself.
These lemmas concern an already compiled matrix. Compilation, denominator
clearing, authentication and completeness of search are outside the kernel.
-/
namespace Fabric1.Joint

abbrev Vector (ι : Type) := ι → Int
structure Row (ι : Type) where
  a : Vector ι
  b : Int
  weight : Int

variable {ι : Type}

def dot (a x : Vector ι) : List ι → Int
  | [] => 0
  | i :: is => a i * x i + dot a x is

def total (rs : List (Row ι)) (i : ι) : Int :=
  match rs with
  | [] => 0
  | r :: rest => r.weight * r.a i + total rest i

def bound : List (Row ι) → Int
  | [] => 0
  | r :: rest => r.weight * r.b + bound rest

def feasible (keys : List ι) (rs : List (Row ι)) (x : Vector ι) :=
  ∀ r ∈ rs, dot r.a x keys ≤ r.b

theorem distribute (r : Row ι) (rs : List (Row ι)) (keys : List ι) (x : Vector ι) :
    dot (total (r :: rs)) x keys = r.weight * dot r.a x keys + dot (total rs) x keys := by
  induction keys with
  | nil => simp [dot]
  | cons i is ih =>
    simp only [dot, ih]
    simp only [total, Int.add_mul, Int.mul_add, Int.mul_assoc]
    omega

theorem combine (keys : List ι) (rs : List (Row ι)) (x : Vector ι)
    (pos : ∀ r ∈ rs, 0 ≤ r.weight) (ok : feasible keys rs x) :
    dot (total rs) x keys ≤ bound rs := by
  induction rs with
  | nil =>
    induction keys with
    | nil => simp [dot, bound]
    | cons i is ih =>
      have h := ih (by simp [feasible])
      simp only [dot, total, Int.zero_mul, Int.zero_add]
      exact h
  | cons r rs ih =>
    have p := pos r (by simp)
    have q := ok r (by simp)
    have head := Int.mul_le_mul_of_nonneg_left q p
    have rest := ih (fun t ht => pos t (by simp [ht])) (fun t ht => ok t (by simp [ht]))
    rw [distribute, bound]
    exact Int.add_le_add head rest

theorem cancel (keys : List ι) (a c x : Vector ι) (h : ∀ i, c i + a i = 0) :
    dot c x keys + dot a x keys = 0 := by
  induction keys with
  | nil => simp [dot]
  | cons i is ih =>
    have atKey : c i * x i + a i * x i = 0 := by rw [← Int.add_mul, h, Int.zero_mul]
    simp only [dot]
    omega

theorem optimal (keys : List ι) (rows : List (Row ι)) (c candidate : Vector ι)
    (positive : ∀ r ∈ rows, 0 ≤ r.weight)
    (zero : ∀ i, c i + total rows i = 0)
    (valid : feasible keys rows candidate)
    (tight : dot c candidate keys = -(bound rows)) :
    feasible keys rows candidate ∧ ∀ x, feasible keys rows x → dot c candidate keys ≤ dot c x keys := by
  refine ⟨valid, ?_⟩
  intro x hx
  have h := combine keys rows x positive hx
  have z := cancel keys (total rows) c x zero
  omega

theorem conflict (keys : List ι) (rows : List (Row ι))
    (positive : ∀ r ∈ rows, 0 ≤ r.weight)
    (zero : ∀ i, total rows i = 0)
    (negative : bound rows < 0) :
    ¬ ∃ x, feasible keys rows x := by
  rintro ⟨x, hx⟩
  have h := combine keys rows x positive hx
  have empty : dot (total rows) x keys = 0 := by
    clear h hx
    induction keys with
    | nil => rfl
    | cons i is ih => simp [dot, zero, ih]
  omega

end Fabric1.Joint
