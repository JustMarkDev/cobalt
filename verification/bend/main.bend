import Base

type Role is Data:
  Owner{}
  Member{}
  Outside{}

type Ref is Data:
  Main{}
  Release{}
  Secret{}
  Malformed{}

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

def main() -> Bool:
  may_write(Owner{}, Release{})
