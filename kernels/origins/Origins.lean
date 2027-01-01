import Std

/-! Two tight bounds on a marked part of a conserved time expansion.
Vertices 0 and 1 stand for the external source and sink. A feasible
assignment conserves the mark on every interior region. Grouping
arcs by recorded intervals allows arbitrary mixing within a step. -/
namespace Fabric1.Origin

structure Arc where
  id : Nat
  src : Nat
  dst : Nat
  cap : Int
  mark : Bool
  target : Bool

abbrev Side := Nat → Bool
abbrev Flow := Arc → Int

def effective (a : Arc) := if a.src = 0 ∧ a.mark = false then 0 else a.cap
def supply (a : Arc) := if a.src = 0 then effective a else 0
def gain (t : Bool) (f : Flow) (a : Arc) :=
  if a.dst = 1 ∧ a.target = t then f a else 0
def cut (t : Bool) (s : Side) (a : Arc) :=
  if s a.src = true ∧ s a.dst = false ∧ (a.dst ≠ 1 ∨ a.target = t)
  then effective a else 0
def net (r : Side) (f : Flow) (a : Arc) :=
  (if r a.dst then f a else 0) - (if r a.src then f a else 0)
def beyond (s : Side) (v : Nat) := v != 1 && !s v
def interior (v : Nat) := v != 0 && v != 1

def total (g : Arc → Int) : List Arc → Int
  | [] => 0
  | a :: rest => g a + total g rest

def legal (f : Flow) (a : Arc) : Prop :=
  a.src ≠ 1 ∧ a.dst ≠ 0 ∧ 0 ≤ f a ∧ f a ≤ effective a ∧
  (a.src = 0 → f a = effective a)

def feasible (xs : List Arc) (f : Flow) : Prop :=
  (∀ a ∈ xs, legal f a) ∧
  (∀ r : Side, r 0 = false → r 1 = false → total (net r f) xs = 0)

theorem legCut (t : Bool) (s : Side) (f : Flow) (a : Arc)
    (hs : s 1 = false) (ok : legal f a) :
    gain t f a + net (beyond s) f a ≤ cut t s a := by
  obtain ⟨src, _, lo, hi, _⟩ := ok
  by_cases dest : a.dst = 1
  · cases h : s a.src <;> by_cases g : a.target = t <;>
      simp [gain, net, beyond, cut, h, dest, src, g, hs] <;> omega
  · cases h : s a.src <;> cases j : s a.dst <;>
      simp [gain, net, beyond, cut, h, j, dest, src] <;> omega

theorem upper (xs : List Arc) (t : Bool) (s : Side) (f : Flow)
    (s0 : s 0 = true) (s1 : s 1 = false) (ok : feasible xs f) :
    total (gain t f) xs ≤ total (cut t s) xs := by
  have law : ∀ ys : List Arc, (∀ a ∈ ys, legal f a) →
      total (gain t f) ys + total (net (beyond s) f) ys ≤ total (cut t s) ys := by
    intro ys valid
    induction ys with
    | nil => simp [total]
    | cons a ys ih =>
      have p := legCut t s f a s1 (valid a (by simp))
      have q := ih (fun x mem => valid x (by simp [mem]))
      simp only [total]
      omega
  have h := law xs ok.1
  rw [ok.2 (beyond s) (by simp [beyond, s0]) (by simp [beyond]), Int.add_zero] at h
  exact h

theorem split (xs : List Arc) (f : Flow) (ok : feasible xs f) :
    total (gain true f) xs + total (gain false f) xs = total supply xs := by
  have edge : ∀ a : Arc, legal f a →
      gain true f a + gain false f a + net interior f a = supply a := by
    intro a ha
    obtain ⟨src, dst, _, _, sat⟩ := ha
    by_cases first : a.src = 0 <;> by_cases last : a.dst = 1 <;> cases h : a.target <;>
      simp [gain, net, interior, supply, first, last, src, dst, h] <;> grind
  have law : ∀ ys : List Arc, (∀ a ∈ ys, legal f a) →
      total (gain true f) ys + total (gain false f) ys + total (net interior f) ys = total supply ys := by
    intro ys valid
    induction ys with
    | nil => simp [total]
    | cons a ys ih =>
      have p := edge a (valid a (by simp))
      have q := ih (fun x mem => valid x (by simp [mem]))
      simp only [total]
      omega
  have h := law xs ok.1
  rw [ok.2 interior (by decide) (by decide), Int.add_zero] at h
  exact h

theorem tight (xs : List Arc) (lo hi f : Flow) (lower higher : Side)
    (a : feasible xs lo) (b : feasible xs hi) (c : feasible xs f)
    (l0 : lower 0 = true) (l1 : lower 1 = false)
    (h0 : higher 0 = true) (h1 : higher 1 = false)
    (left : total (gain false lo) xs = total (cut false lower) xs)
    (right : total (gain true hi) xs = total (cut true higher) xs) :
    feasible xs lo ∧ feasible xs hi ∧
    total (gain true lo) xs ≤ total (gain true f) xs ∧
    total (gain true f) xs ≤ total (gain true hi) xs := by
  have p := upper xs false lower f l0 l1 c
  have q := upper xs true higher f h0 h1 c
  have l := split xs lo a
  have m := split xs f c
  exact ⟨a,b,by omega,by omega⟩

end Fabric1.Origin

namespace Fabric1.Origin

private def insist (p : Bool) (msg : String) : IO Unit :=
  unless p do throw (IO.userError msg)

private def line (input : IO.FS.Stream) (bound : Nat := 4096) : IO String := do
  let row ← input.getLine
  insist (row.utf8ByteSize > 0 && row.utf8ByteSize ≤ bound) "Missing or oversized origin row"
  return row.trimAscii.toString

private def nat (s : String) : IO Nat := do
  let some n := s.toNat? | throw (IO.userError "Expected an unsigned integer")
  return n

structure Totals where
  raw : Int := 0
  low : Int := 0
  high : Int := 0
  deriving Inhabited

private def delta (b : Totals) (q x y : Int) : Totals :=
  ⟨b.raw+q, b.low+x, b.high+y⟩

/- Replay a numeric export without recomputing a maximum flow. Rejection
   also covers an unbalanced *unmarked* ledger or forged exterior bits.
   The ID is a reference to a calculation. This checker does not establish
   which model, simulation or physical process produced the supplied data. -/
def replay (input : IO.FS.Stream) : IO Unit := do
  insist ((← line input) == "fabric1.origins.v1") "Wrong format"
  let ref ← line input
  insist (ref.startsWith "fo_" && ref.length == 67 &&
    (ref.toList.drop 3).all (fun c => c.isDigit || ('a' ≤ c && c ≤ 'f'))) "Bad reference"
  let [ns,ms,es] := (← line input).splitOn " " | throw (IO.userError "Malformed counts")
  let n ← nat ns
  let m ← nat ms
  let some power := es.toInt? | throw (IO.userError "Missing binary scale")
  insist (n ≥ 3 && n ≤ 60000 && m ≥ 1 && m ≤ 180000 && power ≥ -1074 && power ≤ 971) "Counts or scale outside the tracing limits"
  let sides := (← line input (n+2)).toList.toArray
  insist (sides.size == n && sides[0]! == '3' && sides[1]! == '0' &&
    sides.all (fun d => '0' ≤ d && d ≤ '3')) "Invalid cut partition"
  let lower : Side := fun i => sides[i]! == '1' || sides[i]! == '3'
  let higher : Side := fun i => sides[i]! == '2' || sides[i]! == '3'
  let mut vertices : Array Totals := Array.replicate n {}
  let mut lowerCut : Int := 0
  let mut higherCut : Int := 0
  let mut least : Int := 0
  let mut most : Int := 0
  let mut available : Int := 0
  let mut demand : Int := 0
  for i in [:m] do
    let [us,vs,qs,ms,ts,ls,hs] := (← line input).splitOn " " | throw (IO.userError s!"Malformed leg {i}")
    let u ← nat us
    let v ← nat vs
    let q : Int := Int.ofNat (← nat qs)
    let x : Int := Int.ofNat (← nat ls)
    let y : Int := Int.ofNat (← nat hs)
    insist (u < n && v < n && u != 1 && v != 0 && (u != 0 || v != 1)) s!"Bad endpoints at {i}"
    insist ((ms == "0" || (ms == "1" && u == 0)) && (ts == "0" || (ts == "1" && v == 1))) s!"Bad marks at {i}"
    let a : Arc := ⟨i,u,v,q,ms == "1",ts == "1"⟩
    insist (q > 0 && x ≤ effective a && y ≤ effective a) s!"Capacity exceeded at {i}"
    if u == 0 then
      insist (x == effective a && y == effective a) s!"Input mismatch at {i}"
      available := available + supply a
    if a.target then
      demand := demand + q
      least := least + x
      most := most + y
    lowerCut := lowerCut + cut false lower a
    higherCut := higherCut + cut true higher a
    vertices := vertices.modify u (fun b => delta b (-q) (-x) (-y))
    vertices := vertices.modify v (fun b => delta b q x y)
  insist ((← input.getLine).isEmpty) "Unexpected data after last transfer"
  for i in [2:n] do
    let b := vertices[i]!
    insist (b.raw == 0 && b.low == 0 && b.high == 0) s!"Conservation failed at {i}"
  insist (available > 0 && demand > 0 && vertices[1]!.low == available && vertices[1]!.high == available) "Incomplete trace"
  insist (least ≤ most && most ≤ demand && available - least == lowerCut && most == higherCut) "Extrema and cuts differ"
  IO.println s!"Verified {ref}"
  IO.println s!"{n-2} store intervals, {m} arcs. Bounds [{least}, {most}] times 2^{power}."

end Fabric1.Origin

def main : IO Unit := do
  Fabric1.Origin.replay (← IO.getStdin)
