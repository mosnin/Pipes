import Receipt

/-!
  Overload with as few nonzero completions as possible.
  Keep pairs of (fixed demand, available omissions) under a permissible
  selection of alternatives. Independent fills can use any subset of
  those omissions. A dominated pair cannot increase the bound.
-/
namespace Fabric1.Receipt

def added : Tree → Tree → Nat
  | .missing, .amount n => min 1 n
  | .both a b, .both c d | .choice a b, .choice c d => added a c + added b d
  | _, _ => 0

def matchesAt (q : Nat) : Tree → Tree → Bool
  | .amount a, .amount b => a == b
  | .missing, .amount n => decide (n ≤ q)
  | .both a b, .both c d | .choice a b, .choice c d =>
    matchesAt q a c && matchesAt q b d
  | _, _ => false

theorem fits_assignment {q : Nat} {t b : Tree} (h : matchesAt q t b = true) :
    Assign q t b := by
  induction t generalizing b with
  | amount n =>
    cases b <;> simp [matchesAt] at h
    subst n
    exact .keep _
  | missing =>
    cases b <;> simp [matchesAt] at h
    exact .provide _ h
  | both a z l r =>
    cases b <;> simp [matchesAt] at h
    exact .both (l h.1) (r h.2)
  | choice a z l r =>
    cases b <;> simp [matchesAt] at h
    exact .choice (l h.1) (r h.2)

abbrev Offer := Nat × Nat

def above (a b : Offer) : Bool := decide (b.1 ≤ a.1 ∧ b.2 ≤ a.2)

def prune : List Offer → List Offer
  | [] => []
  | x :: xs =>
    let ys := prune xs
    if ys.any (fun y => above y x) then ys else x :: ys.filter (fun y => !(above x y))

theorem lift_offer {p : Offer} {xs : List Offer} (m : p ∈ xs) :
    ∃ a ∈ prune xs, p.1 ≤ a.1 ∧ p.2 ≤ a.2 := by
  induction xs with
  | nil => cases m
  | cons x xs ih =>
    rw [prune]
    simp only [List.mem_cons] at m
    by_cases h : (prune xs).any (fun y => above y x) = true
    · simp only [ite_eq_left h]
      rcases m with rfl | m
      · exact (by simpa [List.any_eq_true, above] using h)
      · exact ih m
    · simp only [ite_eq_right h]
      rcases m with rfl | m
      · exact ⟨_, List.mem_cons_self, Nat.le_refl _, Nat.le_refl _⟩
      · obtain ⟨y, mem, l, r⟩ := ih m
        by_cases b : above x y = true
        · simp only [above, decide_eq_true_eq] at b
          exact ⟨_, List.mem_cons_self, Nat.le_trans l b.1, Nat.le_trans r b.2⟩
        · exact ⟨y, List.mem_cons_of_mem _ (List.mem_filter.mpr ⟨mem, by simp [b]⟩), l, r⟩

def pairSum (x y : Offer) : Offer := (x.1 + y.1, x.2 + y.2)

def offers : Tree → List Offer
  | .amount n => [(n, 0)]
  | .missing => [(0, 1)]
  | .both a b => prune ((offers a).flatMap fun x => (offers b).map (pairSum x))
  | .choice a b => prune (offers a ++ offers b)

def charge (count q : Nat) (x : Offer) := x.1 + min count x.2 * q

theorem raise_charge {count next q n : Nat} {p : Offer} {xs : List Offer}
    (m : p ∈ xs) (c : count ≤ next) (bound : n ≤ charge count q p) :
    ∃ a ∈ prune xs, n ≤ charge next q a := by
  obtain ⟨a, mem, l, r⟩ := lift_offer m
  exact ⟨a, mem, Nat.le_trans bound (Nat.add_le_add l (Nat.mul_le_mul_right q (by omega)))⟩

theorem bill {q : Nat} {t b : Tree} (h : Assign q t b) :
    ∃ p ∈ offers t, peak b ≤ charge (added t b) q p := by
  induction h with
  | keep n => simp [offers, peak, charge, added]
  | provide n le =>
    cases n with
    | zero => simp [offers, peak, charge, added]
    | succ n => simpa [offers, peak, charge, added, Nat.min_def] using le
  | both _ _ l r =>
    obtain ⟨x, hx, lx⟩ := l
    obtain ⟨y, hy, ly⟩ := r
    rw [offers, peak, added]
    apply raise_charge (p := pairSum x y) _ (Nat.le_refl _)
    · apply Nat.le_trans (Nat.add_le_add lx ly)
      unfold charge
      simp only [pairSum]
      rw [Nat.add_add_add_comm, ← Nat.add_mul]
      exact Nat.add_le_add_left (Nat.mul_le_mul_right _ (by omega)) _
    · exact List.mem_flatMap.mpr ⟨x, hx, List.mem_map.mpr ⟨y, hy, rfl⟩⟩
  | @choice a b c d _ _ l r =>
    rw [offers, peak, added]
    rcases Nat.le_total (peak c) (peak d) with h | h
    · obtain ⟨y, hy, ly⟩ := r
      rw [Nat.max_eq_right h]
      exact raise_charge (List.mem_append_right _ hy) (Nat.le_add_left _ _) ly
    · obtain ⟨x, hx, lx⟩ := l
      rw [Nat.max_eq_left h]
      exact raise_charge (List.mem_append_left _ hx) (Nat.le_add_right _ _) lx

def under (t : Tree) (budget q k : Nat) : Bool :=
  (offers t).all fun p => decide (charge k q p ≤ budget)

theorem fewer {t : Tree} {budget q k : Nat} (safe : under t budget q k = true)
    (b : Tree) (h : Assign q t b) (small : added t b ≤ k) : Fits b budget := by
  obtain ⟨p, mem, lo⟩ := bill h
  have hi : charge k q p ≤ budget := of_decide_eq_true ((List.all_eq_true.mp safe) p mem)
  apply (fits_iff b budget).mpr
  exact Nat.le_trans lo (Nat.le_trans (Nat.add_le_add_left
    (Nat.mul_le_mul_right q (by omega)) _) hi)
end Fabric1.Receipt
