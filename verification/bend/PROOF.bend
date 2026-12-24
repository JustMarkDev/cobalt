import Base
import ./main.bend as R
import ./LAWS.bend as Laws

def Laws.owner_writes_valid_refs(ref):
  match ref:
    case R.Main{}:
      {==}
    case R.Release{}:
      {==}
    case R.Secret{}:
      {==}
    case R.Malformed{}:
      {==}

def Laws.outside_never_writes(ref):
  match ref:
    case R.Main{}:
      {==}
    case R.Release{}:
      {==}
    case R.Secret{}:
      {==}
    case R.Malformed{}:
      {==}

def Laws.member_writes_main():
  {==}

def Laws.member_never_writes_secret():
  {==}

def Laws.malformed_never_writes(role):
  match role:
    case R.Owner{}:
      {==}
    case R.Member{}:
      {==}
    case R.Outside{}:
      {==}
