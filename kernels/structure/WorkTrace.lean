/-!
# Work trace removal semantics

A route policy can carry a direction, permission scope, time window,
root and a collection of typed references. The route lists here contain
record identities. A user may hide several records without changing an
authorized reference or deleting a workspace object.

This file proves properties of that specification. It does not verify the
TypeScript fixed point, sorting, UI, authentication or database.
-/
namespace WorkTrace

abbrev Routes := Nat → List Nat → Prop

def visible (G : Routes) (hide : List Nat) (target : Nat) (path : List Nat) : Prop :=
  G target path ∧ ∀ x ∈ hide, x ∉ path

def connected (G : Routes) (hide : List Nat) (target : Nat) : Prop :=
  ∃ path, visible G hide target path

def required (G : Routes) (hide : List Nat) (v target : Nat) : Prop :=
  ∀ path, visible G hide target path → v ∈ path

variable {G : Routes} {used extra route : List Nat} {v w target : Nat}

theorem weaken (h : visible G (extra ++ used) target route) :
    visible G used target route :=
  ⟨h.1, fun x hx => h.2 x (List.mem_append_right extra hx)⟩

theorem shrink (h : connected G (extra ++ used) target) :
    connected G used target := by
  obtain ⟨r, hr⟩ := h
  exact ⟨r, weaken hr⟩

theorem survives (h : visible G used target route) (away : v ∉ route) :
    visible G (v :: used) target route := by
  refine ⟨h.1, ?_⟩
  intro x hx
  cases hx with
  | head => exact away
  | tail _ member => exact h.2 x member

theorem removal (h : required G used v target) :
    ¬ connected G (v :: used) target := by
  rintro ⟨r, hr⟩
  have old : visible G used target r := weaken (extra := [v]) hr
  exact hr.2 v (List.Mem.head _) (h r old)

private theorem present (n : Nat) (r : List Nat) : n ∈ r ∨ n ∉ r := by
  induction r with
  | nil => exact Or.inr (by intro h; cases h)
  | cons x xs smaller =>
    cases Nat.decEq n x with
    | isTrue eq =>
      subst x
      exact Or.inl (List.Mem.head _)
    | isFalse no =>
      cases smaller with
      | inl yes => exact Or.inl (List.Mem.tail _ yes)
      | inr skip =>
        right
        intro h
        cases h with
        | head => exact no rfl
        | tail _ h' => exact skip h'

theorem all_routes (h : ¬ connected G (v :: used) target) :
    required G used v target := by
  intro r hr
  cases present v r with
  | inl yes => exact yes
  | inr no => exact False.elim (h ⟨r, survives hr no⟩)

theorem new_requirement (h : required G used v target) :
    required G (extra ++ used) v target :=
  fun r hr => h r (weaken hr)

def shortest (G : Routes) (hide : List Nat) (target d : Nat) : Prop :=
  (∃ r, visible G hide target r ∧ r.length = d) ∧
  ∀ r, visible G hide target r → d ≤ r.length

theorem distance {a b : Nat} (before : shortest G used target a)
    (after : shortest G (extra ++ used) target b) : a ≤ b := by
  obtain ⟨r, hr, len⟩ := after.1
  exact len ▸ before.2 r (weaken hr)

theorem replacement {d : Nat} (h : shortest G used target d)
    (remains : visible G (extra ++ used) target route)
    (len : route.length = d) :
    shortest G (extra ++ used) target d :=
  ⟨⟨route, remains, len⟩, fun r hr => h.2 r (weaken hr)⟩

end WorkTrace
