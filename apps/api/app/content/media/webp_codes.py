"""How many groups of prefix codes a lossless WebP stream uses, without decoding the picture.

Only as far as the image that names the groups is read (RFC 9649, section 3). That takes a bounded
number of symbols, for all the streams of a file together; a file that needs more is refused.
"""

from __future__ import annotations

from collections.abc import Callable, Iterator

# What the usual encoder writes for a picture of 8 million pixels stays below this.
MAX_SYMBOLS = 80_000
# symbols between two looks at the time
CHECK_EVERY = 256

_LENGTH_ORDER = (17, 18, 0, 1, 2, 3, 4, 5, 16, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15)
_LENGTH_CODES = 24
_DISTANCE_CODES = 40
_WINDOW = 64  # bytes taken at a time
_MAX_CACHE_BITS = 11


class Allowance:
    """The symbols that may still be read of one file; `check` raises once its time is up."""

    def __init__(self, check: Callable[[], None]) -> None:
        self._check = check
        self.used = 0

    def take(self) -> None:
        self.used += 1
        if self.used > MAX_SYMBOLS:
            raise ValueError("too many WebP symbols")
        if self.used % CHECK_EVERY == 0:
            self._check()


class _Bits:
    """The stream, lowest bit first."""

    def __init__(self, data: bytes) -> None:
        self._data = data
        self._position = 0
        self._value = 0
        self._left = 0

    def take(self, count: int) -> int:
        while self._left < count:
            more = self._data[self._position : self._position + _WINDOW]
            if not more:
                raise ValueError("the WebP stream ends too early")
            self._value |= int.from_bytes(more, "little") << self._left
            self._left += 8 * len(more)
            self._position += len(more)
        taken = self._value & ((1 << count) - 1)
        self._value >>= count
        self._left -= count
        return taken


class _Code:
    """A canonical prefix code, from the length of each symbol's."""

    def __init__(self, lengths: list[int]) -> None:
        used = sorted((length, symbol) for symbol, length in enumerate(lengths) if length)
        if not used:
            raise ValueError("a WebP prefix code is empty")
        # a lone symbol takes no bits
        self._only = used[0][1] if len(used) == 1 else None
        self._symbols: dict[int, int] = {}
        code = previous = 0
        for length, symbol in used:
            code <<= length - previous
            # the leading one tells codes of different lengths apart
            self._symbols[1 << length | code] = symbol
            code += 1
            previous = length
        self._longest = previous

    def read(self, bits: _Bits) -> int:
        if self._only is not None:
            return self._only
        code = 1
        for _ in range(self._longest):
            code = code << 1 | bits.take(1)
            symbol = self._symbols.get(code)
            if symbol is not None:
                return symbol
        raise ValueError("a WebP prefix code is incomplete")


def count_code_groups(
    stream: bytes, width: int, height: int, most: int, allowance: Allowance
) -> int:
    """The groups of codes written in `stream`, which starts after the picture's size: as many as
    the highest number of a group asks for.

    ValueError when there are more than `most`, or the stream cannot be read."""
    bits = _Bits(stream)
    seen = set()
    while bits.take(1):
        transform = bits.take(2)
        if transform in seen:
            raise ValueError("a WebP transform is repeated")
        seen.add(transform)
        if transform in (0, 1):  # predictor, colour
            _skip_image(bits, *_blocks(bits, width, height), allowance)
        elif transform == 3:  # palette; few colours are packed several to a pixel
            colours = bits.take(8) + 1
            _skip_image(bits, colours, 1, allowance)
            packed = 3 if colours <= 2 else 2 if colours <= 4 else 1 if colours <= 16 else 0
            width = _divided(width, packed)
    _cache_size(bits)
    if not bits.take(1):
        return 1
    groups = 1
    for group in _literals(bits, *_blocks(bits, width, height), allowance):
        groups = max(groups, group + 1)
        if groups > most:
            raise ValueError("too many WebP code groups")
    return groups


def _divided(size: int, shift: int) -> int:
    return (size + (1 << shift) - 1) >> shift


def _blocks(bits: _Bits, width: int, height: int) -> tuple[int, int]:
    """The size of an image that has one pixel for each block of the picture."""
    shift = bits.take(3) + 2
    return _divided(width, shift), _divided(height, shift)


def _cache_size(bits: _Bits) -> int:
    if not bits.take(1):
        return 0
    size = bits.take(4)
    if not 1 <= size <= _MAX_CACHE_BITS:
        raise ValueError("the size of a WebP colour cache is wrong")
    return 1 << size


def _skip_image(bits: _Bits, width: int, height: int, allowance: Allowance) -> None:
    for _ in _literals(bits, width, height, allowance):
        pass


def _literals(bits: _Bits, width: int, height: int, allowance: Allowance) -> Iterator[int]:
    """The red and green of each pixel written out; all others repeat one of these."""
    cached = _cache_size(bits)
    green = _read_code(bits, 256 + _LENGTH_CODES + cached, allowance)
    red, blue, alpha = (_read_code(bits, 256, allowance) for _ in range(3))
    distance = _read_code(bits, _DISTANCE_CODES, allowance)
    left = width * height
    while left > 0:
        allowance.take()
        symbol = green.read(bits)
        if symbol < 256:
            yield red.read(bits) << 8 | symbol
            blue.read(bits)
            alpha.read(bits)
            left -= 1
        elif symbol < 256 + _LENGTH_CODES:
            left -= _number(bits, symbol - 256)
            _number(bits, distance.read(bits))
        else:
            left -= 1


def _number(bits: _Bits, prefix: int) -> int:
    """A length or distance: its magnitude is the symbol, the rest follows as plain bits."""
    if prefix < 4:
        return prefix + 1
    extra = (prefix - 2) >> 1
    return ((2 + (prefix & 1)) << extra) + bits.take(extra) + 1


def _read_code(bits: _Bits, size: int, allowance: Allowance) -> _Code:
    lengths = [0] * size
    if bits.take(1):  # one or two symbols, written out
        two = bits.take(1)
        lengths[bits.take(8 if bits.take(1) else 1)] = 1
        if two:
            lengths[bits.take(8)] = 1
        return _Code(lengths)

    of_lengths = [0] * len(_LENGTH_ORDER)
    for symbol in _LENGTH_ORDER[: bits.take(4) + 4]:
        of_lengths[symbol] = bits.take(3)
    code = _Code(of_lengths)
    written = 2 + bits.take(2 + 2 * bits.take(3)) if bits.take(1) else size
    at, previous = 0, 8
    while at < size and written:
        written -= 1
        allowance.take()
        length = code.read(bits)
        if length < 16:
            lengths[at] = length
            at += 1
            previous = length or previous
            continue
        if length == 16:
            repeated, times = previous, 3 + bits.take(2)
        elif length == 17:
            repeated, times = 0, 3 + bits.take(3)
        else:
            repeated, times = 0, 11 + bits.take(7)
        if at + times > size:
            raise ValueError("a WebP prefix code is too long")
        lengths[at : at + times] = [repeated] * times
        at += times
    return _Code(lengths)
