import Std

/-!
# Forward and reverse readings of a finite linearized model

Use exact rational partials. Addresses can refer to opening stocks, an
installed parameter at a particular time, or an earlier transport tap.
Overwriting a register is allowed, including in-place updates. A reading
may depend on any number of samples. This argument assumes the supplied
local rules and the chosen branches. It does not justify a branch choice,
floating point evaluation, or a finite intervention in a nonlinear model.
-/
namespace Fabric1.Sensitivity

abbrev State := Nat → Rat
abbrev Reading := List (Nat × Rat)

structure Step where
  dst : Nat
  left : Nat
  right : Nat
  dx : Rat
  dy : Rat

def pair (r : Reading) (s : State) : Rat :=
  match r with
  | [] => 0
  | (i, w) :: tail => w * s i + pair tail s

def weight (k : Nat) (r : Reading) : Rat :=
  match r with
  | [] => 0
  | (i, w) :: tail => if i = k then w + weight k tail else weight k tail

def remove (k : Nat) (r : Reading) : Reading :=
  match r with
  | [] => []
  | (i, w) :: tail => if i = k then remove k tail else (i,w) :: remove k tail

def put (k : Nat) (v : Rat) (s : State) : State :=
  fun i => if i = k then v else s i

theorem overwrite (s : State) (r : Reading) (k : Nat) (v : Rat) :
    pair r (put k v s) = weight k r * v + pair (remove k r) s := by
  induction r with
  | nil => simp [pair, weight, remove, Rat.zero_mul, Rat.zero_add]
  | cons entry tail ih =>
    obtain ⟨i, w⟩ := entry
    by_cases h : i = k
    · simp only [pair, weight, remove, ite_eq_left h, ih, Rat.add_mul, Rat.add_assoc]
      simp [put, h]
    · simp only [pair, weight, remove, ite_eq_right h, ih]
      rw [← Rat.add_assoc, Rat.add_comm (w * _), Rat.add_assoc]
      simp [put, h]

def advance (op : Step) (s : State) : State :=
  put op.dst (op.dx * s op.left + op.dy * s op.right) s

-- Combine all uses of dst, consume its old weight and add both inputs.
-- If left = right, both terms must be kept.
def reverseStep (op : Step) (r : Reading) : Reading :=
  let d := weight op.dst r
  (op.left, d * op.dx) :: (op.right, d * op.dy) :: remove op.dst r

theorem one (s : State) (r : Reading) (op : Step) :
    pair r (advance op s) = pair (reverseStep op r) s := by
  unfold advance
  rw [overwrite]
  simp only [reverseStep, pair, Rat.mul_add, Rat.mul_assoc, Rat.add_assoc]

def forward (p : List Step) (s : State) : State :=
  match p with
  | [] => s
  | op :: rest => forward rest (advance op s)

def back (p : List Step) (r : Reading) : Reading :=
  match p with
  | [] => r
  | op :: rest => reverseStep op (back rest r)

theorem transpose (s : State) (r : Reading) (p : List Step) :
    pair r (forward p s) = pair (back p r) s := by
  induction p generalizing s with
  | nil => rfl
  | cons op rest ih =>
    simp only [forward, back, ih, one]

theorem add (r : Reading) (s t : State) :
    pair r (fun i => s i + t i) = pair r s + pair r t := by
  induction r with
  | nil => simp [pair, Rat.add_zero]
  | cons entry tail ih =>
    obtain ⟨i,w⟩ := entry
    simp only [pair, Rat.mul_add, ih, Rat.add_assoc]
    rw [← Rat.add_assoc (w * t i), Rat.add_comm (w * t i), Rat.add_assoc]

theorem scale (r : Reading) (s : State) (k : Rat) :
    pair r (fun i => s i * k) = pair r s * k := by
  induction r with
  | nil => simp [pair, Rat.zero_mul]
  | cons entry tail ih =>
    obtain ⟨i,w⟩ := entry
    simp only [pair, ih, Rat.add_mul, Rat.mul_assoc]

-- The same increment k applied to all listed copies has the sum of
-- their individual effects. Repeated or opposing contributions are valid.
def copies (members : List State) : State :=
  match members with
  | [] => fun _ => 0
  | m :: tail => fun i => m i + copies tail i

def sumEffects (r : Reading) (members : List State) : Rat :=
  match members with
  | [] => 0
  | m :: tail => pair r m + sumEffects r tail

theorem together (p : List Step) (r : Reading) (members : List State) (k : Rat) :
    pair r (forward p (fun i => copies members i * k)) = sumEffects (back p r) members * k := by
  rw [transpose, scale]
  have h (u : Reading) : pair u (copies members) = sumEffects u members := by
    induction members with
    | nil =>
      induction u with
      | nil => rfl
      | cons entry tail ih =>
        obtain ⟨i,w⟩ := entry
        rw [pair, ih]
        simp [copies, sumEffects, Rat.mul_zero, Rat.zero_add]
    | cons m tail ih =>
      simp only [copies, sumEffects, add, ih]
  rw [h]

-- Write x + 2y. Reuse the output twice and then subtract an old input.
def coupled : List Step := [⟨2,0,1,1,2⟩, ⟨2,2,2,1,1⟩, ⟨3,2,0,1,-1⟩]
example : weight 0 (back coupled [(3,1)]) = 1 := by decide +kernel
example : weight 1 (back coupled [(3,1)]) = 4 := by decide +kernel
example : weight 2 (back coupled [(3,1)]) = 0 := by decide +kernel

#print axioms overwrite
#print axioms one
#print axioms transpose
#print axioms add
#print axioms scale
#print axioms together

end Fabric1.Sensitivity
