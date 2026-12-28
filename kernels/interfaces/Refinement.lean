import Std

/-!
# Observable interfaces

A state of an observer represents all concrete states possible after a
public history, closed under hidden actions. Each observer has its own
state type. The propositions are about these observers given a common
event alphabet and a fixed ownership of each label. Completion, private
divergence and deadlock are final observations. Waiting is nonfinal.

An explicit relation certificate covers all finite public histories.
A counterexample at the end of one admitted history disproves every
such certificate. Service refinements can be chained on the same
alphabet. Private closure, graph extraction and hashes are outside these
theorems. The hypotheses give no timing or physical guarantees.
-/

namespace Fabric1.Interfaces

variable {E S T U : Type}

structure Alphabet (E : Type) where
  input : E → Prop
  final : E → Prop
  observation : E → Prop
  command : ∀ e, input e → ¬ observation e

structure Observer (E S : Type) where
  start : S
  may : S → E → Prop
  must : S → E → Prop
  next : S → E → S
  valid : ∀ s e, must s e → may s e

variable (k : Alphabet E) (a : Observer E S) (b : Observer E T) (c : Observer E U)

/-- The candidate cannot drop any guaranteed input, or invent a reply. -/
def Honors (s : S) (t : T) : Prop :=
  (∀ e, k.input e → a.must s e → b.must t e) ∧
  (∀ e, ¬ k.input e → b.may t e → a.may s e)

def Continue (s : S) (t : T) (e : E) : Prop :=
  ¬ k.final e ∧ ((k.input e ∧ a.must s e) ∨ (¬ k.input e ∧ b.may t e))

structure Certificate (rel : S → T → Prop) : Prop where
  initial : rel a.start b.start
  localGuarantees : ∀ s t, rel s t → Honors k a b s t
  closed : ∀ s t e, rel s t → Continue k a b s t e → rel (a.next s e) (b.next t e)

/-- A history is stored in reverse order to make one-step extension direct. -/
inductive Reached : List E → S → T → Prop
  | start : Reached [] a.start b.start
  | move {path : List E} {s : S} {t : T} {e : E} :
    Reached path s t → Continue k a b s t e →
    Reached (e :: path) (a.next s e) (b.next t e)

theorem sound {rel : S → T → Prop} (cert : Certificate k a b rel)
    {s t path} (run : Reached k a b path s t) : rel s t := by
  induction run with
  | start => exact cert.initial
  | move _ taken ih => exact cert.closed _ _ _ ih taken

theorem every_history {rel : S → T → Prop} (cert : Certificate k a b rel)
    {s t path} (run : Reached k a b path s t) : Honors k a b s t :=
  cert.localGuarantees s t (sound k a b cert run)

theorem separating_history {s t path} (run : Reached k a b path s t)
    (fault : ¬ Honors k a b s t) : ¬ ∃ rel, Certificate k a b rel := by
  rintro ⟨_, cert⟩
  exact fault (every_history k a b cert run)

/-- If all obligations hold, the reachable pairs themselves are a certificate. -/
theorem complete (ok : ∀ path s t, Reached k a b path s t → Honors k a b s t) :
    Certificate k a b (fun s t => ∃ path, Reached k a b path s t) := by
  constructor
  · exact ⟨[], .start⟩
  · rintro s t ⟨path, h⟩
    exact ok path s t h
  · rintro s t e ⟨path, h⟩ enabled
    exact ⟨e :: path, .move h enabled⟩

/-- Relational composition retains all service obligations. -/
theorem chain {p : S → T → Prop} {q : T → U → Prop}
    (ab : Certificate k a b p) (bc : Certificate k b c q) :
    Certificate k a c (fun s u => ∃ t, p s t ∧ q t u) := by
  constructor
  · exact ⟨b.start, ab.initial, bc.initial⟩
  · rintro s u ⟨t, h, g⟩
    have l := ab.localGuarantees s t h
    have r := bc.localGuarantees t u g
    exact ⟨fun e i w => r.1 e i (l.1 e i w), fun e o w => l.2 e o (r.2 e o w)⟩
  · rintro s u e ⟨t, h, g⟩ ⟨nf, advance⟩
    refine ⟨b.next t e, ab.closed s t e h ⟨nf, ?_⟩, bc.closed t u e g ⟨nf, ?_⟩⟩
    · exact advance.imp_right fun w => ⟨w.1, (bc.localGuarantees t u g).2 e w.1 w.2⟩
    · exact advance.imp_left fun w => ⟨w.1, (ab.localGuarantees s t h).1 e w.1 w.2⟩

structure Peer (rel : S → T → Prop) : Prop where
  initial : rel a.start b.start
  possible : ∀ s t, rel s t → ∀ e, a.may s e ↔ b.may t e
  ready : ∀ s t, rel s t → ∀ e, ¬ k.observation e → (a.must s e ↔ b.must t e)
  closed : ∀ s t, rel s t → ∀ e, ¬ k.final e → a.may s e → rel (a.next s e) (b.next t e)

theorem peer_service {p : S → T → Prop} (ab : Peer k a b p) :
    Certificate k a b p := by
  constructor
  · exact ab.initial
  · intro s t h
    exact ⟨fun e i => (ab.ready s t h e (k.command e i)).mp,
      fun e _ => (ab.possible s t h e).mpr⟩
  · rintro s t e h ⟨nf, taken⟩
    apply ab.closed s t h e nf
    exact taken.elim (fun w => a.valid s e w.2) (fun w => (ab.possible s t h e).mpr w.2)

theorem peer_reverse {p : S → T → Prop} (ab : Peer k a b p) :
    Peer k b a (fun t s => p s t) := by
  constructor
  · exact ab.initial
  · exact fun t s h e => (ab.possible s t h e).symm
  · exact fun t s h e f => (ab.ready s t h e f).symm
  · exact fun t s h e f w => ab.closed s t h e f ((ab.possible s t h e).mpr w)

theorem peer_chain {p : S → T → Prop} {q : T → U → Prop}
    (ab : Peer k a b p) (bc : Peer k b c q) :
    Peer k a c (fun s u => ∃ t, p s t ∧ q t u) := by
  constructor
  · exact ⟨b.start, ab.initial, bc.initial⟩
  · rintro s u ⟨t,h,g⟩ e
    exact (ab.possible s t h e).trans (bc.possible t u g e)
  · rintro s u ⟨t,h,g⟩ e f
    exact (ab.ready s t h e f).trans (bc.ready t u g e f)
  · rintro s u ⟨t,h,g⟩ e nf taken
    exact ⟨b.next t e, ab.closed s t h e nf taken,
      bc.closed t u g e nf ((ab.possible s t h e).mp taken)⟩

end Fabric1.Interfaces
