import Base

# A pure reference model for the permission and ref-validation step that
# guards a write to a registry ref.
#
# The real check answers three questions at once:
#   1. is this ref well formed (does it name a real branch/tag)?
#   2. may this role write that ref at all?
#   3. is a protected ref ever writable by a non-owner?
#
# Roles and refs are closed sums so the laws can cover every constructor.
# `Malformed` stands for a ref that failed syntactic validation: an empty
# name, a missing refs/heads/ prefix, "..", or a name with a forbidden
# character. It must never reach the permission table as a writable ref.

type Role is Data:
  Owner{}
  Member{}
  Outside{}

type Ref is Data:
  Main{}
  Release{}
  Secret{}
  Malformed{}

# A well-formed ref is exactly the set of real ref names. Malformed is the
# only constructor that fails validation in this model.
def valid_ref(ref: Ref) -> Bool:
  match ref:
    case Main{}:
      True{}
    case Release{}:
      True{}
    case Secret{}:
      True{}
    case Malformed{}:
      False{}

# Permission and ref validation in one total, pure function.
#
# Owners may write every well-formed ref, including the secret one.
# Members may write main and release refs, but not secret refs.
# Outside identities may write nothing.
# Nobody may write a malformed ref, whatever their role.
def may_write(role: Role, ref: Ref) -> Bool:
  match role ref:
    case Owner{} Main{}:
      True{}
    case Owner{} Release{}:
      True{}
    case Owner{} Secret{}:
      True{}
    case Owner{} Malformed{}:
      False{}
    case Member{} Main{}:
      True{}
    case Member{} Release{}:
      True{}
    case Member{} Secret{}:
      False{}
    case Member{} Malformed{}:
      False{}
    case Outside{} Main{}:
      False{}
    case Outside{} Release{}:
      False{}
    case Outside{} Secret{}:
      False{}
    case Outside{} Malformed{}:
      False{}

# A small executable sample. `bend main.bend` prints True{}.
def main() -> Bool:
  may_write(Owner{}, Release{})
