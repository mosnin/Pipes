"""Check the native Pion C export against Python's arbitrary precision integers."""
import ctypes
import itertools
import pathlib
import sys

library = ctypes.CDLL(str(pathlib.Path(sys.argv[1]).resolve()))
capacity = library.capacity
capacity.restype = ctypes.c_int32
capacity.argtypes = [ctypes.c_int32] * 4
levels = [-2147483648, -1, *range(64), 1023, 1073741824, 2147483646, 2147483647]
count = 0
for limit, left, right in itertools.product(levels, repeat=3):
    for exclusive in (0, 1):
        need = max(left, right) if exclusive else left + right
        expected = -1 if min(left, right) < 0 or need > limit else need
        result = capacity(limit, left, right, exclusive)
        if result != expected:
            raise ValueError((limit, left, right, exclusive, expected, result))
        count += 1
print("Pion native checks passed", count)
