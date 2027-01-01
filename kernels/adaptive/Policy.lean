import Std

/-!
# Conditional guarantees for a measurement policy

Integers represent quantities with a common positive scale. A box is
modeled by a predicate on the true value of every sensor. Leaf bounds
are hypotheses from a separate operating analysis. These lemmas do not
verify its compiler, search code, optimality, timing or any physical device.
-/
namespace Fabric1.Adaptive

abbrev Signal (ι : Type) := ι → Int
abbrev Box (ι : Type) := Signal ι → Prop

variable {ι : Type}

inductive Tree (ι : Type) where
  | leaf (command : Int)
  | test (sensor : ι) (threshold : Int) (low high : Tree ι)

def choose (y : Signal ι) : Tree ι → Int
  | .leaf q => q
  | .test i t l h => if y i ≤ t then choose y l else choose y h

/-- The tolerance of a command is spent at both ends of its
    admissible interval. Equality at either end is allowed. -/
theorem erosion (lo hi q tol u : Int)
    (a : lo + tol ≤ q) (b : q ≤ hi - tol)
    (c : q - tol ≤ u) (d : u ≤ q + tol) :
    lo ≤ u ∧ u ≤ hi := by omega

/-- Bound a true signal throughout the interval since the reading. -/
theorem staleness (x start y err rate elapsed horizon : Int)
    (a : start - err ≤ y) (b : y ≤ start + err)
    (c : start - rate * elapsed ≤ x) (d : x ≤ start + rate * elapsed)
    (e : elapsed ≤ horizon) (f : 0 ≤ rate) :
    y - (err + rate * horizon) ≤ x ∧ x ≤ y + (err + rate * horizon) := by
  have z := Int.mul_le_mul_of_nonneg_left e f
  omega

/-- Each cut restricts only the measured coordinate. Both closed
    subregions may overlap. Each must support its own decision. -/
def Good (P : Signal ι → Int → Prop) (r : Signal ι) (tol : Int) :
    Tree ι → Box ι → Prop
  | .leaf q, B => ∀ x, B x → ∀ u, q - tol ≤ u → u ≤ q + tol → P x u
  | .test i t l h, B =>
      Good P r tol l (fun x => B x ∧ x i ≤ t + r i) ∧
      Good P r tol h (fun x => B x ∧ t - r i ≤ x i)

/-- A true input and an imperfect reading select a certified leaf.
    This holds at every instant where the per-sensor radius bound
    and the actuator tolerance both hold. -/
theorem covers (P : Signal ι → Int → Prop) (r : Signal ι) (tol : Int)
    (x y : Signal ι) (u : Int)
    (within : ∀ i, y i - r i ≤ x i ∧ x i ≤ y i + r i)
    (tree : Tree ι) (B : Box ι) (inside : B x)
    (ok : Good P r tol tree B)
    (low : choose y tree - tol ≤ u) (high : u ≤ choose y tree + tol) :
    P x u := by
  induction tree generalizing B with
  | leaf q =>
    simp only [Good] at ok
    exact ok x inside u low high
  | test i t l h il ih =>
    simp only [Good] at ok
    have hxy := within i
    by_cases cut : y i ≤ t
    · simp only [choose, ite_eq_left cut] at low high
      exact il _ ⟨inside, by omega⟩ ok.1 low high
    · simp only [choose, ite_eq_right cut] at low high
      exact ih _ ⟨inside, by omega⟩ ok.2 low high

end Fabric1.Adaptive
