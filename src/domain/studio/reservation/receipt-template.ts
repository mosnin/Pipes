// Checked against kernels/resource/proof/{Receipt,Pressure}.lean by the tests.
export const template=`import Std

/-!
  Declared capacity of one installed resource. Each occurrence contributes
  one leaf, even if its local reservation is missing. The bookkeeping
  convention for a missing amount is zero. Coverage is checked separately.
  Groups combine simultaneous demands or select one of two alternatives.
-/
namespace Fabric1.Receipt

inductive Tree where
  | amount (units : Nat)
  | missing
  | both (left right : Tree)
  | choice (left right : Tree)

def peak : Tree → Nat
  | .amount n => n
  | .missing => 0
  | .both a b => peak a + peak b
  | .choice a b => max (peak a) (peak b)

def valid : Tree → Bool
  | .amount n => decide (n ≤ 2147483647)
  | .missing => true
  | .both a b | .choice a b => valid a && valid b

def leaves : Tree → Nat
  | .amount _ | .missing => 1
  | .both a b | .choice a b => leaves a + leaves b

def omitted : Tree → Nat
  | .amount _ => 0
  | .missing => 1
  | .both a b | .choice a b => omitted a + omitted b

/-- Demand under one permitted selection of the declared alternatives.
    A parent always adds its own charge outside the choice of children. -/
inductive Use : Tree → Nat → Prop where
  | own (n : Nat) : Use (.amount n) n
  | unknown : Use .missing 0
  | together {a b x y} (l : Use a x) (r : Use b y) : Use (.both a b) (x + y)
  | left {a b x} (l : Use a x) : Use (.choice a b) x
  | right {a b y} (r : Use b y) : Use (.choice a b) y

def Fits (tree : Tree) (budget : Nat) := ∀ n, Use tree n → n ≤ budget

theorem bounded {t : Tree} {n : Nat} (u : Use t n) : n ≤ peak t := by
  induction u with
  | own | unknown => exact Nat.le_refl _
  | together _ _ a b => exact Nat.add_le_add a b
  | left _ l => exact Nat.le_trans l (Nat.le_max_left _ _)
  | right _ r => exact Nat.le_trans r (Nat.le_max_right _ _)

theorem attained (tree : Tree) : Use tree (peak tree) := by
  induction tree with
  | amount n => exact .own n
  | missing => exact .unknown
  | both _ _ a b => exact .together a b
  | choice a b l r =>
    rw [peak]
    rcases Nat.le_total (peak a) (peak b) with h | h
    · rw [Nat.max_eq_right h]
      exact .right r
    · rw [Nat.max_eq_left h]
      exact .left l

theorem fits_iff (t : Tree) (budget : Nat) : Fits t budget ↔ peak t ≤ budget :=
  ⟨fun h => h _ (attained t), fun h _ u => Nat.le_trans (bounded u) h⟩

theorem exact_peak (t : Tree) (n : Nat) (h : peak t = n) :
    Use t n ∧ Fits t n := by
  subst n
  exact ⟨attained t, fun _ u => bounded u⟩

/-- Replacing an omitted charge with a nonnegative amount can never
    decrease demand, provided the schedule and the other amounts stay fixed. -/
inductive Completion : Tree → Tree → Prop where
  | same (a : Tree) : Completion a a
  | add (n : Nat) : Completion .missing (.amount n)
  | both {a b c d} (l : Completion a c) (r : Completion b d) :
      Completion (.both a b) (.both c d)
  | choice {a b c d} (l : Completion a c) (r : Completion b d) :
      Completion (.choice a b) (.choice c d)

theorem monotone {a b : Tree} (h : Completion a b) : peak a ≤ peak b := by
  induction h with
  | same => exact Nat.le_refl _
  | add => exact Nat.zero_le _
  | both _ _ l r => exact Nat.add_le_add l r
  | choice _ _ l r => simp only [peak]; omega

theorem still_over {a b : Tree} {k : Nat} (h : Completion a b)
    (over : k < peak a) : ¬ Fits b k :=
  fun ok => Nat.not_le_of_lt (Nat.lt_of_lt_of_le over (monotone h)) ((fits_iff b k).mp ok)


/-- Keep every declared amount and the entire schedule. Complete each
    missing amount independently with any natural number up to q. -/
inductive Assign (q : Nat) : Tree → Tree → Prop where
  | keep (n : Nat) : Assign q (.amount n) (.amount n)
  | provide (n : Nat) (h : n ≤ q) : Assign q .missing (.amount n)
  | both {a b c d} (l : Assign q a c) (r : Assign q b d) :
      Assign q (.both a b) (.both c d)
  | choice {a b c d} (l : Assign q a c) (r : Assign q b d) :
      Assign q (.choice a b) (.choice c d)

def fill (q : Nat) : Tree → Tree
  | .amount n => .amount n
  | .missing => .amount q
  | .both a b => .both (fill q a) (fill q b)
  | .choice a b => .choice (fill q a) (fill q b)

def Covers (t : Tree) (budget q : Nat) :=
  ∀ b, Assign q t b → Fits b budget

theorem reaches (t : Tree) {p q : Nat} (h : p ≤ q) : Assign q t (fill p t) := by
  induction t with
  | amount n => exact .keep n
  | missing => exact .provide p h
  | both _ _ a b => exact .both a b
  | choice _ _ a b => exact .choice a b

theorem sandwich {t b : Tree} {q : Nat} (h : Assign q t b) :
    peak t ≤ peak b ∧ peak b ≤ peak (fill q t) := by
  induction h with
  | keep | provide => simp only [peak, fill]; omega
  | both _ _ l r | choice _ _ l r => simp only [peak, fill]; omega

theorem covers_iff (t : Tree) (budget q : Nat) :
    Covers t budget q ↔ peak (fill q t) ≤ budget := by
  constructor
  · intro ok
    exact (fits_iff _ _).mp (ok _ (reaches t (Nat.le_refl q)))
  · intro ok b h
    exact (fits_iff _ _).mpr (Nat.le_trans (sandwich h).2 ok)

theorem threshold (t : Tree) (budget m : Nat)
    (safe : peak (fill m t) ≤ budget)
    (bad : budget < peak (fill (m + 1) t)) (q : Nat) :
    Covers t budget q ↔ q ≤ m := by
  rw [covers_iff]
  constructor
  · intro ok
    by_cases h : m + 1 ≤ q
    · have lo := (sandwich (reaches t h)).2
      omega
    · omega
  · intro ok
    exact Nat.le_trans (sandwich (reaches t ok)).2 safe

theorem cannot_cover (t : Tree) (budget : Nat) (bad : budget < peak t)
    (q : Nat) : ¬ Covers t budget q := by
  intro ok
  exact Nat.not_le_of_lt bad (Nat.le_trans (sandwich (reaches t (Nat.le_refl q))).1
    ((covers_iff t budget q).mp ok))

theorem all_bounded (t : Tree) (budget m : Nat)
    (top : peak (fill m t) ≤ budget) (q : Nat) (h : q ≤ m) :
    Covers t budget q :=
  (covers_iff t budget q).mpr (Nat.le_trans (sandwich (reaches t h)).2 top)

end Fabric1.Receipt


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
`;
